import { PGlite } from '@electric-sql/pglite'
import { readFile, readdir } from 'node:fs/promises'

export const people = [1, 2, 3].map((n) => '00000000-0000-4000-8000-00000000000' + n)
export async function createDb(seed = false) {
  const db = new PGlite()
  await db.exec(`
    create schema auth;
    create role anon;
    create role authenticated;
    create role service_role;
    create table auth.users(id uuid primary key);
    create function auth.uid() returns uuid language sql as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    insert into auth.users values ('${people[0]}'), ('${people[1]}'), ('${people[2]}');
  `)
  for (const file of (await readdir('supabase/migrations'))
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    await db.exec(await readFile('supabase/migrations/' + file, 'utf8'))
  }
  await db.exec(`insert into tandem.members(id,name,accounts) values
    ('${people[0]}','Kabir','{"Bank of India"}'),
    ('${people[1]}','Mira','{"Primary","Secondary"}');`)
  if (seed) await db.exec(await readFile('local/sample.sql', 'utf8'))
  return db
}

const calls = {
  ledger: ['', []],
  enqueue_capture: [
    '$1,$2,$3,$4,$5::jsonb',
    ['credential', 'ocr', 'photo', 'account_label', 'draft'],
  ],
  finish_capture: ['$1,$2,$3::jsonb,$4', ['capture_id', 'attempt_no', 'receipt', 'failure']],
  retry_capture: ['$1,$2', ['capture_id', 'actor']],
  capture_image: ['$1', ['capture_id']],
  resolve_capture: ['$1,$2::jsonb,$3', ['capture_id', 'item', 'remember']],
  save_entry: ['$1::jsonb,$2', ['item', 'remember']],
  delete_entry: ['$1', ['entry_id']],
  phone_authorized: ['$1', ['credential']],
  phone_token: ['$1', ['issue']],
  forget_merchant: ['$1', ['original_label']],
  save_saving: ['$1::jsonb', ['item']],
  delete_saving: ['$1', ['saving_id']],
  save_goal: ['$1::jsonb', ['item']],
  delete_goal: ['$1', ['goal_id']],
  save_profile: ['$1,$2::text[]', ['display_name', 'labels']],
  record_upi: ['$1,$2::jsonb,$3', ['credential', 'receipt', 'try_ai']],
  apply_vision: [
    '$1,$2,$3,$4,$5',
    ['credential', 'entry_id', 'source_label', 'recipient', 'suggestion'],
  ],
  save_device: ['$1,$2::jsonb', ['address', 'secrets']],
  take_news: ['', []],
  drop_device: ['$1', ['address']],
  record_expense: ['$1,$2::jsonb', ['credential', 'receipt']],
}
export function invoke(db, user, name, args = {}, role = 'authenticated') {
  if (!Object.hasOwn(calls, name)) throw Error('Unknown operation')
  const [slots, keys] = calls[name]
  return db.transaction(async (tx) => {
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [people[user] ?? ''])
    await tx.exec('set local role ' + role)
    const { rows } = await tx.query(
      `select public.${name}(${slots}) as result`,
      keys.map((k) => args[k]),
    )
    return rows[0].result
  })
}
