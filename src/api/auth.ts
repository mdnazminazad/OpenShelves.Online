import { loadAccount, register as registerReader, signIn as signInReader, signOut as signOutReader, type ReaderUser } from '../lib/readerAccount';

export type User = ReaderUser;

export async function register(data: { name: string; email: string; password: string }): Promise<{ user: User }> {
  const user = await registerReader(data.name, data.email, data.password);
  return { user };
}

export async function login(data: { email: string; password: string }): Promise<{ user: User }> {
  const user = await signInReader(data.email, data.password);
  return { user };
}

export async function logout(): Promise<void> {
  await signOutReader();
}

export async function getCurrentUser(): Promise<User | null> {
  const state = await loadAccount();
  return state.user;
}
