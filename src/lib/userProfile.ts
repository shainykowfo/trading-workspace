// Личный файл «Документы/Trading Journal Data/profile.json»: Rust кладёт его в window до загрузки страницы.
import type { Lang } from './i18n'
import type { Profile } from './profile'

export type UserProfile = Partial<Omit<Profile, 'coachTask'>> & { lang?: Lang; coachTask?: string }

export const userProfile = (globalThis as { __TW_PROFILE__?: UserProfile }).__TW_PROFILE__
