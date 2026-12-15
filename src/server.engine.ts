// The engine without Express: https://angular.dev/guide/ssr#non-nodejs, served by node:http.
import { AngularAppEngine, createRequestHandler } from '@angular/ssr';
import { createWebRequestFromNodeRequest, isMainModule, writeResponseToNodeResponse } from '@angular/ssr/node';
import { createServer } from 'node:http';

const angularApp = new AngularAppEngine();

async function handle(request: Request): Promise<Response> {
  try {
    return (await angularApp.handle(request)) ?? new Response(null, { status: 404 });
  } catch (error) {
    console.error('host caught:', error);

    return new Response(null, { status: 500 });
  }
}

// Only when started directly, as in the generated server.ts: the build imports this file to extract the routes.
if (isMainModule(import.meta.url) || process.env['pm_id']) {
  createServer(async (req, res) => {
    try {
      await writeResponseToNodeResponse(await handle(createWebRequestFromNodeRequest(req)), res);
    } catch (error) {
      console.error('host caught:', error);
      if (!res.headersSent) {
        res.statusCode = 500;
      }
      res.end();
    }
  }).listen(Number(process.env['PORT'] ?? 4000), () => console.log(`listening on ${process.env['PORT'] ?? 4000}`));
}

export const reqHandler = createRequestHandler(handle);
