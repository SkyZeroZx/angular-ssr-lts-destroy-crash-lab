# Angular SSR destroy hook crash on 21.2.x

One request for a page whose `ngOnDestroy` throws ends the Node process on servers built on `AngularAppEngine`, on `@angular/ssr` 21.2.33, the current `v21-lts` release. [#34777](https://github.com/angular/angular-cli/pull/34777) fixed it in 22.3.1 and was not backported to `21.2.x`.

An `ng new --ssr` app on published `@angular/ssr` 21.2.33 and Angular 21.2.27, Node 24, with `RenderMode.Server` on `**` and one page, [src/app/shop.ts](src/app/shop.ts). There is no `HttpClient`, no initializer and no backend, and the client doesn't abort.

```ts
// ShopItem, the page at /shop/:id
template: `
  <h1>{{ item().name }}</h1>
  <p>{{ item().price }} EUR</p>
  <app-reviews />
`,

// Reviews, its child
ngOnInit(): void {
  this.subscription = this.reviews.count$.subscribe((n) => this.count.set(n));
}

ngOnDestroy(): void {
  this.subscription.unsubscribe();
}
```

## Why

`/shop/999` isn't in the catalog, so `item()` is `undefined` and the binding throws. Angular reports the error and stops the first update of that view, so `Reviews.ngOnInit` never runs. When the render ends Angular destroys the application and still calls `Reviews.ngOnDestroy`, which throws because `this.subscription` was never assigned.

On 21.2.x `@angular/ssr` calls `platformRef.destroy()` [from a `setTimeout` with nothing around it](https://github.com/angular/angular-cli/blob/v21.2.33/packages/angular/ssr/src/utils/ng.ts#L179-L189), so that error is an uncaught exception. `AngularNodeAppEngine`, the Express entry `ng new --ssr` generates, [installs process-wide handlers](https://github.com/angular/angular-cli/blob/v21.2.33/packages/angular/ssr/node/src/app-engine.ts#L49) that log it, and survives. `AngularAppEngine` installs none, and that function isn't exported.

#34777 [puts a `catch` around that call](https://github.com/angular/angular-cli/blob/v22.3.1/packages/angular/ssr/src/utils/ng.ts#L264-L277). It went to `main` and `22.3.x` with the fixes for [#34754](https://github.com/angular/angular-cli/issues/34754), the aborted-request crash. On `21.2.x` an abort doesn't destroy the platform, but the timer is the same, and a destroy hook can throw at the end of an ordinary render, as it does here. 21.2.32 and 21.2.33 were released after the fix, without it.

## Manual test

```sh
npm ci
npm run build
node dist/engine/server/server.mjs &
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:4000/shop/1
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:4000/shop/999
curl -s -o /dev/null -w '%{http_code}\n' http://localhost:4000/shop/1
```

```text
200
200
000
```

`/shop/999` gets its answer, a 200 with an empty `<h1>`. Then the server logs both errors and exits with code 1. With `node --stack-trace-limit=100` the second one ends in the timer (paths shortened):

```text
TypeError: Cannot read properties of undefined (reading 'unsubscribe')
    at e.ngOnDestroy (dist/engine/server/main.server.mjs:107:603)
    ...
    at e.destroy (dist/engine/server/main.server.mjs:32:41886)
    at Timeout._onTimeout (dist/engine/server/main.server.mjs:79:4105)
    at listOnTimeout (node:internal/timers:685:17)
    at process.processTimers (node:internal/timers:618:7)

Node.js v24.20.0
```

`angular.json` allows `localhost`. A request with any other `Host` gets a 400 and is never rendered.

## Both entries

`npm run poc` sends the same three requests to each server file, in a fresh process:

| Entry | What it is | `GET /shop/999` |
| --- | --- | --- |
| [src/server.engine.ts](src/server.engine.ts) | `AngularAppEngine` on `node:http`, from the [SSR guide](https://github.com/angular/angular/blob/v21.2.27/adev/src/content/guide/ssr.md#non-nodejs) | 200, then the process exits |
| [src/server.ts](src/server.ts) | Express + `AngularNodeAppEngine`, as `ng new --ssr` generates it | 200, stays up, `uncaughtException` in the log |

```text
node v24.20.0

AngularAppEngine on node:http (src/server.engine.ts)
  GET /shop/1   -> HTTP 200                   process: alive
  GET /shop/999 -> HTTP 200                   process: EXITED with code 1
  GET /shop/1   -> no response (ECONNREFUSED) process: EXITED with code 1
  log: ERROR TypeError: Cannot read properties of undefined (reading 'name') | TypeError: Cannot read properties of undefined (reading 'unsubscribe')

AngularNodeAppEngine + Express (src/server.ts, as generated)
  GET /shop/1   -> HTTP 200                   process: alive
  GET /shop/999 -> HTTP 200                   process: alive
  GET /shop/1   -> HTTP 200                   process: alive
  log: ERROR TypeError: Cannot read properties of undefined (reading 'name') | uncaughtException TypeError: Cannot read properties of undefined (reading 'unsubscribe')
```

Node 22.23.3 and 26.12.0 print the same ([results](results)). In 120 more runs on Node 24.20.0 the `AngularAppEngine` process exited 120 times. In 16 of them it exited before the body of `/shop/999` was complete, and that line reads `HTTP 200, cut`.

## Controls

- `@angular/ssr` 22.3.1 and Angular 22.3.3, the current `latest`, same source: both entries stay up and log `An error occurred while destroying the platform.`

  ```sh
  npm install @angular/common@22.3.3 @angular/compiler@22.3.3 @angular/core@22.3.3 @angular/platform-browser@22.3.3 @angular/platform-server@22.3.3 @angular/router@22.3.3 @angular/ssr@22.3.1 @angular/build@22.3.1 @angular/cli@22.3.1 @angular/compiler-cli@22.3.3 typescript@~6.0.2
  npm run build
  npm run poc
  ```

- The `catch` from #34777 on the installed 21.2.33 package: both entries stay up, with the same log line. #34777 doesn't cherry-pick onto `21.2.x` as it is, `ng.ts` conflicts and `ng_spec.ts` doesn't exist there, so [controls/ssr-destroy-catch.patch](controls/ssr-destroy-catch.patch) has only the `catch`.

  ```sh
  git apply controls/ssr-destroy-catch.patch
  npm run build
  npm run poc
  ```

- The two handlers `@angular/ssr/node` installs for its own engine, at the top of `src/server.engine.ts`: alive, and the error is logged instead. That's the workaround on 21.2.x:

  ```ts
  process.on('unhandledRejection', (error) => console.error('unhandledRejection', error));
  process.on('uncaughtException', (error) => console.error('uncaughtException', error));
  ```

- A zone.js app, with `zone.js` in `polyfills` and `provideZoneChangeDetection({ eventCoalescing: true })` as `ng new --zoneless=false` generates them: the same as zoneless on both entries, with `zone.js` 0.16.4 (what it installs) and 0.15.1.
- `/shop/1`, an id that exists: alive, it's the first and the third request of every run.

Measured 2026-12-14: `@angular/ssr`, `@angular/build` and `@angular/cli` 21.2.33, Angular 21.2.27, express 5.3.0, Node 22.23.3, 24.20.0 and 26.12.0 on Linux. Control: `@angular/ssr`, `@angular/build` and `@angular/cli` 22.3.1, Angular 22.3.3.
