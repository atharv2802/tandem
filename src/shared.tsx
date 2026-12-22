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
  return <span className={'avatar ' + (alt ? 'alt' : '')}>{member.name[0].toUpperCase()}</span>
}
