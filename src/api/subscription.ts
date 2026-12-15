/**
 * Subscriptions API Stubs
 * 
 * Replace with real Node.js + MySQL API calls (e.g. INSERT INTO subscriptions / UPDATE subscriptions).
 */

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
  selectedBookIds: string[];
  shippingAddress: {
    fullName: string;
    street: string;
    city: string;
    country: string;
    postalCode: string;
  };
}

// Replace with real Node.js + MySQL API calls
export async function createSubscription(payload: CreateSubscriptionPayload): Promise<Subscription> {
  console.log('[API Stub] Subscription: Creating subscription', payload);
  await new Promise((resolve) => setTimeout(resolve, 1000));

  const newSubscription: Subscription = {
    id: `sub_${Date.now()}`,
    userId: 'usr_current',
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

// Replace with real Node.js + MySQL API calls
export async function updateSubscription(subscriptionId: string, updates: Partial<Subscription>): Promise<Subscription> {
  console.log('[API Stub] Subscription: Updating subscription', subscriptionId, updates);
  await new Promise((resolve) => setTimeout(resolve, 600));

  const existing = localStorage.getItem('openshelves_active_subscription');
  const currentSub: Subscription = existing
    ? JSON.parse(existing)
    : {
        id: subscriptionId,
        userId: 'usr_current',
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

// Replace with real Node.js + MySQL API calls
export async function pauseSubscription(subscriptionId: string): Promise<Subscription> {
  console.log('[API Stub] Subscription: Pausing subscription', subscriptionId);
  return updateSubscription(subscriptionId, { status: 'paused' });
}

// Replace with real Node.js + MySQL API calls
export async function resumeSubscription(subscriptionId: string): Promise<Subscription> {
  console.log('[API Stub] Subscription: Resuming subscription', subscriptionId);
  return updateSubscription(subscriptionId, { status: 'active' });
}

// Replace with real Node.js + MySQL API calls
export async function cancelSubscription(subscriptionId: string): Promise<Subscription> {
  console.log('[API Stub] Subscription: Cancelling subscription', subscriptionId);
  return updateSubscription(subscriptionId, { status: 'cancelled' });
}
