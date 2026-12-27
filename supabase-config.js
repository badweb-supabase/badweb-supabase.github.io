window.BADWEB_SUPABASE_URL = 'https://ljemvvbxpfaoajsoebtf.supabase.co';
window.BADWEB_SUPABASE_KEY = 'sb_publishable_vHXbTJENRIXu7cNZZvUytQ_zcWQS7ev';

window.sb = window.supabase.createClient(
  window.BADWEB_SUPABASE_URL,
  window.BADWEB_SUPABASE_KEY
);
window.SUPABASE_CONFIG = {
  url: window.BADWEB_SUPABASE_URL,
  anonKey: window.BADWEB_SUPABASE_KEY
};