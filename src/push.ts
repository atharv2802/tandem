import { rpc, showcase } from './data'

const key = import.meta.env.VITE_PUSH_KEY
export const canNotify = Boolean(key) && !showcase
// An iPhone allows this only after Tandem is added to the Home Screen.
export const supported = 'PushManager' in window && 'serviceWorker' in navigator

export async function subscription() {
  if (!canNotify || !supported) return null
  const worker = await navigator.serviceWorker.getRegistration('/')
  return (await worker?.pushManager.getSubscription()) ?? null
}
async function save(phone: PushSubscription) {
  const { endpoint, keys } = phone.toJSON()
  await rpc('save_device', { address: endpoint, secrets: keys })
}
/* Whether this phone hears about payments. Saving again keeps it with whoever is signed in. */
export async function listening() {
  await starting
  const phone = await subscription()
  if (phone) await save(phone)
  return Boolean(phone)
}
export async function start() {
  if ((await Notification.requestPermission()) !== 'granted')
    throw Error('Notifications are blocked. Allow them for Tandem in your phone’s settings.')
  await navigator.serviceWorker.register('/push.js')
  const worker = await navigator.serviceWorker.ready
  await save(
    await worker.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key }),
  )
}
let starting: Promise<void> | undefined
/* On by default in the Home Screen app, until someone turns it off in Settings. A phone only
   shows its own permission question after a tap, so the first tap anywhere asks. */
export function startByDefault() {
  const installed = matchMedia('(display-mode: standalone)').matches
  if (!canNotify || !supported || !installed || localStorage.quiet) return
  const begin = () => {
    starting = start().catch(() => {})
  }
  if (Notification.permission === 'granted') begin()
  if (Notification.permission !== 'default') return
  const once = { once: true, capture: true }
  document.addEventListener('click', begin, once)
  return () => document.removeEventListener('click', begin, once)
}
export async function stop() {
  const phone = await subscription()
  if (!phone) return
  await rpc('save_device', { address: phone.endpoint, secrets: null })
  await phone.unsubscribe()
}
