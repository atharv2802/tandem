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
