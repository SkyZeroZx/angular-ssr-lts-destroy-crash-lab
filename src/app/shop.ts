import { Component, Injectable, OnDestroy, OnInit, computed, inject, input, signal } from '@angular/core';
import { BehaviorSubject, Subscription } from 'rxjs';

const CATALOG: Record<string, { name: string; price: number }> = {
  '1': { name: 'Keyboard', price: 49 },
  '2': { name: 'Mouse', price: 19 },
};

@Injectable({ providedIn: 'root' })
export class ReviewsService {
  readonly count$ = new BehaviorSubject(12);
}

/**
 * The subscribe-in-ngOnInit / unsubscribe-in-ngOnDestroy pair found in most Angular code bases.
 * There is nothing wrong with it as long as ngOnInit always runs before ngOnDestroy.
 */
@Component({
  selector: 'app-reviews',
  template: `<p>{{ count() }} reviews</p>`,
})
export class Reviews implements OnInit, OnDestroy {
  private readonly reviews = inject(ReviewsService);
  protected readonly count = signal(0);
  private subscription!: Subscription;

  ngOnInit(): void {
    this.subscription = this.reviews.count$.subscribe((n) => this.count.set(n));
  }

  ngOnDestroy(): void {
    this.subscription.unsubscribe();
  }
}

/**
 * A page that reads a field of the entity named in the URL without checking that the entity exists.
 * For an unknown id the binding throws, which Angular reports to the ErrorHandler.
 */
@Component({
  selector: 'app-shop-item',
  imports: [Reviews],
  template: `
    <h1>{{ item().name }}</h1>
    <p>{{ item().price }} EUR</p>
    <app-reviews />
  `,
})
export class ShopItem {
  readonly id = input.required<string>();
  protected readonly item = computed(() => CATALOG[this.id()]);
}
