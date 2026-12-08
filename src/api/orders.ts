/**
 * Orders API Stubs
 * 
 * Replace with real Node.js + MySQL API calls (e.g. SELECT * FROM orders JOIN order_items ...).
 */

export interface OrderItem {
  bookId: string;
  title: string;
  author: string;
  coverImage: string;
}

export interface Order {
  id: string;
  subscriptionId: string;
  orderNumber: string;
  status: 'processing' | 'shipped' | 'delivered';
  trackingNumber?: string;
  carrier?: string;
  items: OrderItem[];
  shippedDate?: string;
  estimatedDeliveryDate: string;
  totalAmount: number;
}

export const MOCK_ORDERS: Order[] = [
  {
    id: 'ord_901',
    subscriptionId: 'sub_active',
    orderNumber: 'BN-2026-0801',
    status: 'shipped',
    trackingNumber: 'TRK-984029104',
    carrier: 'DHL Express',
    items: [
      {
        bookId: 'book_1',
        title: 'The Starlight Archive',
        author: 'Elena Rostova',
        coverImage: '/covers/book_1.svg',
      },
      {
        bookId: 'book_2',
        title: 'Whispers of the Deep Blue',
        author: 'Marcus Vance',
        coverImage: '/covers/book_2.svg',
      },
    ],
    shippedDate: '2026-08-05',
    estimatedDeliveryDate: '2026-08-12',
    totalAmount: 32.00,
  },
];

// Replace with real Node.js + MySQL API calls
export async function getOrders(): Promise<Order[]> {
  console.log('[API Stub] Orders: Fetching user order history');
  await new Promise((resolve) => setTimeout(resolve, 400));
  return MOCK_ORDERS;
}

// Replace with real Node.js + MySQL API calls
export async function getOrderById(id: string): Promise<Order | undefined> {
  console.log('[API Stub] Orders: Fetching order details', id);
  await new Promise((resolve) => setTimeout(resolve, 300));
  return MOCK_ORDERS.find((o) => o.id === id);
}
