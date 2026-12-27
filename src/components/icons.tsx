import {
  Activity, AlarmClock, Apple, Backpack, Banknote, Bath, Beef, Beer, Bell, BedDouble, BicepsFlexed, Bike, Blocks, BookHeart, BookOpen, Brain, Briefcase, Brush, Bus,
  Cake, Calculator, Calendar, CalendarDays, CalendarRange, Camera, Car, Carrot, Cat, ChartColumn, Check, Cigarette, CigaretteOff, CircleCheck, CircleDashed, ClipboardCheck, Clock, Cloud, CloudSun,
  Coffee, Coins, Cookie, CreditCard, Croissant, Dog, Download, Droplet, Dumbbell, EggFried, Euro, Film, Fish, Flame, Flower2, Folder, FolderOpen, Footprints, Frown, Gamepad2, Gift, GraduationCap, Guitar,
  Hand, Headphones, Heart, Hourglass, House, Images, Landmark, Languages, Laptop, Laugh, Layers, LayoutDashboard, LayoutGrid, Leaf, Library, Lightbulb, ListChecks, Lock, Mail, MapPin, Medal, Meh,
  MessageCircleHeart, Mic, Microscope, Milk, Moon, MoonStar, Mountain, Music, NotebookPen, Package, Palette, PartyPopper, PawPrint, Pencil, PersonStanding, Phone, PhoneOff, PiggyBank, Pill, Pin, Pizza, Plane, Plus,
  Puzzle, Rainbow, Receipt, Refrigerator, Repeat, Rocket, Ruler, Salad, Scale, Search, Settings, Share, Shirt, ShoppingBasket, ShoppingCart, ShowerHead, Smartphone, Smile, Snowflake, Sofa, Soup, Sparkles, SprayCan, Sprout, SquareCheck, Star, Sun, Sunrise,
  Target, Ticket, Timer, TrainFront, Trash2, TreePalm, TriangleAlert, Trophy, Tv, User, Users, UsersRound, UtensilsCrossed, Volleyball, Wallet, WandSparkles, WashingMachine, Waves, Wind, Wine, Wrench, Zap,
  type LucideIcon } from 'lucide-react';
import type { NavItem, WidgetId } from '../types';

/** Ein Symbol pro Bereich – in Sidebar, Bereichsleiste, Suche und Dashboard gleich */
export const PAGE_ICONS: Record<string, LucideIcon> = {
  heute: Sun,
  bereiche: LayoutGrid,
  plus: Plus,
  dashboard: House,
  kalender: Calendar,
  aufgaben: ListChecks,
  notizen: NotebookPen,
  gewohnheiten: Repeat,
  routinen: Sunrise,
  wecker: AlarmClock,
  rueckblick: Smile,
  tagebuch: BookHeart,
  baukasten: Blocks,
  geteilt: UsersRound,
  wochenplan: CalendarRange,
  abend: MoonStar,
  ziele: Target,
  projekte: Rocket,
  training: Dumbbell,
  finanzen: Wallet,
  einkauf: ShoppingCart,
  abos: CreditCard,
  essen: UtensilsCrossed,
  menschen: Users,
  reisen: Plane,
  knubbel: PawPrint,
  sachen: Package,
  rauchen: Cigarette,
  licht: Lightbulb,
  kurse: GraduationCap,
  lernen: Layers,
  pruefungen: ClipboardCheck,
  noten: ChartColumn,
  fokus: Timer,
  musik: Music,
  schauen: Tv,
  lesen: BookOpen,
  alben: Images,
  tools: LayoutGrid,
  einstellungen: Settings,
  suche: Search,
  assistentin: WandSparkles,
  bearbeiten: Pencil,
  'dashboard-bearbeiten': LayoutDashboard,
};

export const WIDGET_ICONS: Partial<Record<WidgetId, LucideIcon>> = {
  stats: ChartColumn,
  clock: Clock,
  quick: Zap,
  notes: NotebookPen,
  music: Music,
  tools: LayoutGrid,
  tasks: ListChecks,
  projects: Rocket,
  transactions: Receipt,
  watching: Tv,
  reading: BookOpen,
  habits: Sparkles,
  period: Clock,
  exams: ClipboardCheck,
  trainings: Dumbbell,
  calendar: Calendar,
  courses: GraduationCap,
  albums: Images,
  vision: Target,
  rings: Repeat,
  focus: Timer,
  budget: Wallet,
  shopping: ShoppingCart,
  review: MessageCircleHeart,
  birthdays: Cake,
  meals: UtensilsCrossed,
  trip: Plane,
};

export function Icon({ icon: Glyph, size = 18 }: { icon: LucideIcon; size?: number }) {
  return <Glyph size={size} strokeWidth={1.9} aria-hidden="true" className="lucide-icon" />;
}

/** Symbol eines Sidebar-Eintrags: eigenes Emoji, wenn gesetzt – sonst das Linien-Symbol */
export function NavIcon({ item, size = 19 }: { item: Pick<NavItem, 'path' | 'icon'>; size?: number }) {
  if (item.icon.trim()) return <span className="nav-emoji" aria-hidden>{item.icon}</span>;
  const Glyph = PAGE_ICONS[item.path] ?? LayoutGrid;
  return <Icon icon={Glyph} size={size} />;
}

/**
 * Emojis aus den Daten (Gewohnheiten, Routinen, Töpfe, Widgets …) und ihr Linien-Symbol.
 * Was hier fehlt, erscheint als Emoji ohne Farbe.
 */
export const EMOJI_ICONS: Record<string, LucideIcon> = {
  '🎨': Palette, '📱': Smartphone, '📲': Download, '🔒': Lock, '❤️': Heart, '📍': MapPin, '🎙️': Mic, '☁️': Cloud,
  '🗓️': CalendarDays, '📅': Calendar, '🎓': GraduationCap, '⏱️': Timer, '⏱': Timer, '🐷': PiggyBank, '🔁': Repeat,
  '💳': CreditCard, '🎵': Music, '🧾': Receipt, '📦': Package, '🚬': Cigarette, '⭐': Star, '🌟': Star, '💡': Lightbulb, '📝': NotebookPen, '✅': CircleCheck,
  '✓': Check, '💸': Banknote, '🚀': Rocket, '🧠': Brain, '🏋️': Dumbbell, '📚': Library, '📖': BookOpen, '📸': Camera, '📷': Camera,
  '🛒': ShoppingCart, '🔥': Flame, '🎯': Target, '💶': Euro, '🗂️': FolderOpen, '📌': Pin, '☀️': Sun, '📁': Folder,
  '🗑️': Trash2, '💼': Briefcase, '🔔': Bell, '📤': Share, '🪄': WandSparkles, '📺': Tv, '🍽️': UtensilsCrossed, '🧰': Wrench,
  '✨': Sparkles, '🎂': Cake, '✈️': Plane, '⏳': Hourglass, '⭕': CircleDashed, '🌄': Mountain, '🧩': Puzzle, '💪': BicepsFlexed,
  '🌱': Sprout, '💰': Coins, '📏': Ruler, '📐': Ruler, '☕': Coffee, '🌿': Leaf, '🎉': PartyPopper, '⚠️': TriangleAlert, '🌙': Moon,
  '⏰': AlarmClock, '⚡': Zap, '👋': Hand, '✏️': Pencil, '€': Euro, '🧮': Calculator, '☑️': SquareCheck, '👥': UsersRound,
  '🧘': PersonStanding, '🤸': PersonStanding, '💧': Droplet, '🌊': Waves, '🏊': Waves, '🏃': Footprints, '🚶': Footprints, '👟': Footprints, '🚴': Bike, '🚲': Bike, '⚽': Volleyball, '🏐': Volleyball,
  '🥗': Salad, '🥦': Carrot, '🥕': Carrot, '🍎': Apple, '🍏': Apple, '🥖': Croissant, '🥐': Croissant, '🥩': Beef, '🐟': Fish, '🧀': Milk, '🥛': Milk, '🧊': Snowflake, '❄️': Snowflake, '🥫': Soup, '🍲': Soup, '🍝': Soup,
  '🍫': Cookie, '🍪': Cookie, '🍕': Pizza, '🍳': EggFried, '🧃': Milk, '🍺': Beer, '🍷': Wine, '😴': BedDouble, '🛏️': BedDouble, '💤': BedDouble, '🎸': Guitar, '🎧': Headphones, '🎬': Film, '🎟️': Ticket, '🎮': Gamepad2,
  '🧹': Brush, '🪥': Brush, '🚿': ShowerHead, '🛁': Bath, '🧴': SprayCan, '🧺': WashingMachine, '👕': Shirt, '💊': Pill, '🚭': CigaretteOff, '📵': PhoneOff, '📞': Phone, '✉️': Mail, '💻': Laptop, '🖥️': Laptop,
  '🏠': House, '🛋️': Sofa, '🚗': Car, '🚌': Bus, '🚆': TrainFront, '🚋': TrainFront, '🏖️': TreePalm, '🌴': TreePalm, '🎒': Backpack, '🏦': Landmark, '🎁': Gift, '🏆': Trophy, '🏅': Medal, '🥇': Medal,
  '👤': User, '🗣️': Languages, '🌅': Sunrise, '🌤️': CloudSun, '🌈': Rainbow, '🌬️': Wind, '🌸': Flower2, '🌻': Flower2, '🐕': Dog, '🐶': Dog, '🐱': Cat, '🐾': PawPrint, '📊': ChartColumn, '⚖️': Scale, '🔬': Microscope,
  '🧑‍🤝‍🧑': Users, '❤️‍🩹': Heart, '🫀': Activity, '🧺️': ShoppingBasket, '🥶': Refrigerator, '😄': Laugh, '🙂': Smile, '😐': Meh, '🙁': Frown, '😖': Frown, '⚙️': Settings,
};

/** Führendes Emoji eines Titels, z. B. „🎨“ aus „🎨 Design“ */
export const leadingEmoji = (text: string) => text.match(/^(?:[\p{Extended_Pictographic}\p{Emoji_Presentation}✓€][\uFE0F\u200D]*)+/u)?.[0] ?? '';

/** Linien-Symbol zu einem Emoji (mit oder ohne Variantenzeichen) */
export const emojiIcon = (emoji: string): LucideIcon | undefined =>
  EMOJI_ICONS[emoji] ?? EMOJI_ICONS[emoji.replace(/\uFE0F/g, '')] ?? EMOJI_ICONS[`${emoji}\uFE0F`];

/** Symbol für ein Emoji: Linien-Symbol, wenn es eins gibt, sonst das Emoji selbst */
export function Sym({ emoji, size = 17 }: { emoji: string; size?: number }) {
  const Glyph = emojiIcon(emoji);
  if (Glyph) return <Icon icon={Glyph} size={size} />;
  return <span className="sym-emoji" aria-hidden>{emoji}</span>;
}

export { stripEmoji } from '../lib/headline';

/** Das neue Logo (A) */
export function Logo({ size = 26 }: { size?: number }) {
  return <img className="brand-logo" src={`${import.meta.env.BASE_URL}icons/logo-64.png`} width={size} height={size} alt="" />;
}
