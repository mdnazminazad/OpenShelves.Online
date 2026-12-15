/**
 * OpenShelves API Client Config
 * 
 * Replace mock responses below with real Node.js + MySQL API calls using fetch / axios.
 */

export const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:5000/api/v1';

export interface ApiResponse<T> {
  success: boolean;
  data?: T;
  message?: string;
  error?: string;
}

// Generic helper for API requests when connected to real Node.js + MySQL backend
export async function apiRequest<T>(
  endpoint: string,
  options: RequestInit = {}
): Promise<ApiResponse<T>> {
  // --- Replace with real Node.js + MySQL API calls ---
  try {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${localStorage.getItem('openshelves_token') || ''}`,
        ...options.headers,
      },
      ...options,
    });
    
    const data = await response.json();
    return data;
  } catch (err: any) {
    console.warn(`[API Client] Mock mode active or request failed: ${err.message}`);
    throw err;
  }
}
