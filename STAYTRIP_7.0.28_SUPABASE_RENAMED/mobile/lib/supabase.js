import 'react-native-url-polyfill/auto';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createClient } from '@supabase/supabase-js';

const url = process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!url || !key) {
  console.warn('StayTrip: Supabase is not configured. Add EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY to mobile/.env');
}
export const supabase = url && key ? createClient(url, key, {
  auth: { storage: AsyncStorage, autoRefreshToken: true, persistSession: true, detectSessionInUrl: false }
}) : null;

function client() {
  if (!supabase) throw new Error('Chưa cấu hình Supabase URL và Publishable/Anon Key.');
  return supabase;
}
export async function signUp(email, password, displayName) {
  const { data, error } = await client().auth.signUp({ email: email.trim(), password, options: { data: { display_name: displayName || '' } } });
  if (error) throw error;
  return data;
}
export async function signIn(email, password) {
  const { data, error } = await client().auth.signInWithPassword({ email: email.trim(), password });
  if (error) throw error;
  return data;
}
export async function signOut() {
  const { error } = await client().auth.signOut();
  if (error) throw error;
}
export async function getApprovedListings({ limit = 50 } = {}) {
  const { data, error } = await client().from('listings').select('*').eq('status','approved').order('created_at',{ascending:false}).limit(limit);
  if (error) throw error;
  return data || [];
}
export async function createListing(input) {
  const { data: { user } } = await client().auth.getUser();
  if (!user) throw new Error('Bạn cần đăng nhập.');
  const payload = { ...input, owner_id: user.id, status: 'pending' };
  const { data, error } = await client().from('listings').insert(payload).select().single();
  if (error) throw error;
  return data;
}
export async function uploadListingImage(uri, contentType = 'image/jpeg') {
  const { data: { user } } = await client().auth.getUser();
  if (!user) throw new Error('Bạn cần đăng nhập.');
  const response = await fetch(uri);
  const blob = await response.blob();
  const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
  const path = `${user.id}/${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
  const { error } = await client().storage.from('listing-images').upload(path, blob, { contentType, upsert: false });
  if (error) throw error;
  const { data } = client().storage.from('listing-images').getPublicUrl(path);
  return { path, publicUrl: data.publicUrl };
}
export async function reportListing({ listingId, reportedUserId = null, reason, details = '' }) {
  const { data: { user } } = await client().auth.getUser();
  if (!user) throw new Error('Bạn cần đăng nhập.');
  const { data, error } = await client().from('reports').insert({
    reporter_id: user.id, listing_id: listingId, reported_user_id: reportedUserId,
    reason, details
  }).select().single();
  if (error) throw error;
  return data;
}
export async function blockUser(blockedUserId) {
  const { data: { user } } = await client().auth.getUser();
  if (!user) throw new Error('Bạn cần đăng nhập.');
  const { error } = await client().from('user_blocks').upsert({ blocker_id: user.id, blocked_id: blockedUserId });
  if (error) throw error;
}
export async function deleteMyAccount() {
  const { data: { session } } = await client().auth.getSession();
  if (!session) throw new Error('Bạn cần đăng nhập.');
  const { error } = await client().functions.invoke('delete-account', {
    headers: { Authorization: `Bearer ${session.access_token}` },
    body: {}
  });
  if (error) throw error;
  await client().auth.signOut();
}
