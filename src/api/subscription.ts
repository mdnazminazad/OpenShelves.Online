import { createReaderSubscription, loadAccount, updateReaderSubscriptionStatus } from '../lib/readerAccount';

export interface Subscription {
  id: string;
  userId: string;
  planId: string;
  billingCycle: 'monthly' | 'annual';
  status: 'active' | 'paused' | 'cancelled';
  selectedBookIds: string[];
  nextShipmentDate: string;
  createdAt: string;
}

export interface CreateSubscriptionPayload {
  planId: string;
  billingCycle: 'monthly' | 'annual';
  genres?: string[];
  readingGoal?: string;
  selectedBookIds: string[];
  shippingAddress: {
    fullName: string;
    street: string;
    city: string;
    country: string;
    postalCode: string;
  };
}

export async function createSubscription(payload: CreateSubscriptionPayload): Promise<Subscription> {
  const account = await loadAccount().catch(() => ({ ready: true, user: null }));
  if (account.user) {
    const { subscription } = await createReaderSubscription(payload);
    return {
      id: subscription.id,
      userId: subscription.readerId,
      planId: subscription.planId,
      billingCycle: subscription.billingCycle,
      status: subscription.status,
      selectedBookIds: subscription.selectedBookIds ?? [],
      nextShipmentDate: subscription.nextShipmentDate,
      createdAt: subscription.createdAt,
    };
  }

  const newSubscription: Subscription = {
    id: `sub_${Date.now()}`,
    userId: 'guest',
    planId: payload.planId,
    billingCycle: payload.billingCycle,
    status: 'active',
    selectedBookIds: payload.selectedBookIds,
    nextShipmentDate: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
    createdAt: new Date().toISOString(),
  };
  localStorage.setItem('openshelves_active_subscription', JSON.stringify(newSubscription));
  return newSubscription;
}

export async function updateSubscription(subscriptionId: string, updates: Partial<Subscription>): Promise<Subscription> {
  const account = await loadAccount().catch(() => ({ ready: true, user: null }));
  if (account.user && updates.status) {
    const { subscription } = await updateReaderSubscriptionStatus(subscriptionId, updates.status);
    return {
      id: subscription.id,
      userId: subscription.readerId,
      planId: subscription.planId,
      billingCycle: subscription.billingCycle,
      status: subscription.status,
      selectedBookIds: subscription.selectedBookIds ?? [],
      nextShipmentDate: subscription.nextShipmentDate,
      createdAt: subscription.createdAt,
    };
  }

  const existing = localStorage.getItem('openshelves_active_subscription');
  const currentSub: Subscription = existing
    ? JSON.parse(existing)
    : {
        id: subscriptionId,
        userId: 'guest',
        planId: 'plan_2_books',
        billingCycle: 'monthly',
        status: 'active',
        selectedBookIds: [],
        nextShipmentDate: '2026-09-01',
        createdAt: new Date().toISOString(),
      };
  const updated = { ...currentSub, ...updates };
  localStorage.setItem('openshelves_active_subscription', JSON.stringify(updated));
  return updated;
}

export const pauseSubscription = (subscriptionId: string) => updateSubscription(subscriptionId, { status: 'paused' });
export const resumeSubscription = (subscriptionId: string) => updateSubscription(subscriptionId, { status: 'active' });
export const cancelSubscription = (subscriptionId: string) => updateSubscription(subscriptionId, { status: 'cancelled' });
