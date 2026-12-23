import type { Member } from './data'
import {
  ArrowLeftRight,
  CircleDashed,
  CircleParking,
  Clapperboard,
  Coffee,
  CreditCard,
  Fuel,
  GraduationCap,
  HeartPulse,
  House,
  Plane,
  ShoppingBag,
  ShoppingBasket,
  Sparkles,
  TrainFront,
  Utensils,
  Zap,
} from 'lucide-react'
export const categories: Record<string, typeof Coffee> = {
  Food: Utensils,
  Groceries: ShoppingBasket,
  Shopping: ShoppingBag,
  Fuel,
  Parking: CircleParking,
  Transport: TrainFront,
  Entertainment: Clapperboard,
  Healthcare: HeartPulse,
  Utilities: Zap,
  Rent: House,
  Travel: Plane,
  Education: GraduationCap,
  'Personal Care': Sparkles,
  Subscriptions: CreditCard,
  Transfers: ArrowLeftRight,
  Uncategorized: CircleDashed,
}
export function Avatar({ member, alt = false }: { member: Member; alt?: boolean }) {
  return (
    <span title={member.name} aria-label={member.name} className={'av ' + (alt ? 's' : '')}>
      <svg viewBox="0 0 30 18" aria-hidden>
        <path
          d={
            alt
              ? 'M7 20C1 12 0 1 5 0s7 9 8 18ZM17 18C17 8 20-1 25 0s4 12-2 20Z'
              : 'M14 20q-1-5 0-9C7 12 3 8 2 3c7-1 11 1 13 6C17 2 22 0 29 1c-1 7-6 11-13 10q-1 5 0 9Z'
          }
        />
      </svg>
      {member.name[0].toUpperCase()}
    </span>
  )
}

const brands: Record<string, [string, string, string]> = {
  blinkit: ['#ffda2b', '#203820', 'b'],
  swiggy: ['#ff641e', '#fff', 'S'],
  myntra: ['#fce3ef', '#be246c', 'M'],
  uber: ['#292a2c', '#fff', 'U'],
  westside: ['#f7e9d8', '#875828', 'W'],
  zepto: ['#efe4ff', '#772194', 'Z'],
  dmart: ['#dcf2e3', '#216747', 'D'],
  zomato: ['#e53648', '#fff', 'z'],
  amazon: ['#f3ebdf', '#563b25', 'a'],
}
export function MerchantIcon({ merchant, category }: { merchant: string; category: string }) {
  const name = merchant.toLowerCase()
  const Icon =
    name === 'blue tokai'
      ? Coffee
      : Object.hasOwn(categories, category)
        ? categories[category]
        : ShoppingBag
  const [background, color, letter] = Object.hasOwn(brands, name)
    ? brands[name]
    : category === 'Parking' || name === 'blue tokai'
      ? ['#e1ebff', '#3467af']
      : category === 'Food' || category === 'Fuel'
        ? ['#fff0de', '#a45d22']
        : ['#dcf2e6', '#12644b']
  return (
    <span aria-hidden className="logo" style={{ background, color }}>
      {letter || <Icon />}
    </span>
  )
}
