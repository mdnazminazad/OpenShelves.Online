/**
 * Authentication API Stubs
 * 
 * Replace with real Node.js + MySQL API calls (e.g. Express auth router + JWT / MySQL users table).
 */

export interface User {
  id: string;
  name: string;
  email: string;
  avatarUrl?: string;
  subscriptionPlanId?: string;
  createdAt: string;
}

export interface AuthResponse {
  user: User;
  token: string;
}

// Replace with real Node.js + MySQL API calls
export async function register(data: { name: string; email: string; password: string }): Promise<AuthResponse> {
  console.log('[API Stub] Auth: Registering user', data.email);
  // Simulating API network delay
  await new Promise((resolve) => setTimeout(resolve, 800));
  
  const mockUser: User = {
    id: `usr_${Date.now()}`,
    name: data.name,
    email: data.email,
    avatarUrl: `https://api.dicebear.com/7.x/avataaars/svg?seed=${encodeURIComponent(data.name)}`,
    createdAt: new Date().toISOString(),
  };
  
  const mockToken = `jwt_mock_${Math.random().toString(36).substring(2)}`;
  localStorage.setItem('openshelves_token', mockToken);
  localStorage.setItem('openshelves_user', JSON.stringify(mockUser));
  
  return { user: mockUser, token: mockToken };
}

// Replace with real Node.js + MySQL API calls
export async function login(data: { email: string; password: string }): Promise<AuthResponse> {
  console.log('[API Stub] Auth: Logging in user', data.email);
  await new Promise((resolve) => setTimeout(resolve, 800));

  const mockUser: User = {
    id: 'usr_101',
    name: 'Eleanor Vance',
    email: data.email,
    avatarUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&q=80&w=250',
    subscriptionPlanId: 'plan_2_books',
    createdAt: '2024-01-15T00:00:00.000Z',
  };

  const mockToken = 'jwt_mock_token_active';
  localStorage.setItem('openshelves_token', mockToken);
  localStorage.setItem('openshelves_user', JSON.stringify(mockUser));

  return { user: mockUser, token: mockToken };
}

// Replace with real Node.js + MySQL API calls
export async function logout(): Promise<void> {
  console.log('[API Stub] Auth: Logging out user');
  localStorage.removeItem('openshelves_token');
  localStorage.removeItem('openshelves_user');
}

// Replace with real Node.js + MySQL API calls
export async function getCurrentUser(): Promise<User | null> {
  console.log('[API Stub] Auth: Fetching current session user');
  const storedUser = localStorage.getItem('openshelves_user');
  if (storedUser) {
    return JSON.parse(storedUser);
  }
  return null;
}
