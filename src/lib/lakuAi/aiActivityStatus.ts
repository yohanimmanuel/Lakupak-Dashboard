export type AssistantActivity = 'account' | 'model' | 'product_lookup' | 'places' | 'form';

/** One label for the server step that is running now. It changes only when that step changes. */
export function assistantActivityLabel(status: AssistantActivity, locale: string): string {
  const id = locale.toLowerCase().startsWith('id');
  if (status === 'account') return id ? 'Membaca data akun' : 'Reading your account';
  if (status === 'product_lookup') return id ? 'Mencari informasi produk' : 'Looking up the product';
  if (status === 'places') return id ? 'Mencari toko di sekitar' : 'Searching nearby stores';
  if (status === 'form') return id ? 'Mengisi formulir' : 'Filling the form';
  return id ? 'Menyusun jawaban' : 'Drafting a reply';
}
