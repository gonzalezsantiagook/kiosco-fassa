// ============================================================
//  CONFIGURACIÓN
//  Si SUPABASE_URL y SUPABASE_ANON_KEY están vacíos, el sistema
//  arranca en MODO DEMO (los datos quedan solo en este navegador).
//  Para usarlo de verdad, completá estos dos valores con los de tu
//  proyecto de Supabase (Project Settings → API). Ver README.md.
// ============================================================
export const CONFIG = {
  SUPABASE_URL: 'https://euflsunltknhjymjymmy.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable__zqjGhrzyphNYn6ne_Hggw_IF2pWIcS',

  // Permite entrar escribiendo solo "usuario" en vez de un email:
  // "kiosco" se convierte en "kiosco@kiosco.app".
  USER_DOMAIN: 'kiosco.app',
};
