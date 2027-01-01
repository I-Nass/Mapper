create table if not exists ai_custom_mode (
  mode_id uuid primary key default gen_random_uuid(),
  name text not null unique,
  system_prompt text not null,
  quick_prompt text not null default '',
  created_at timestamptz not null default now()
);

create table if not exists ai_encrypted_key (
  provider text primary key,
  salt_b64 text not null,
  iv_b64 text not null,
  cipher_b64 text not null,
  updated_at timestamptz not null default now()
);
