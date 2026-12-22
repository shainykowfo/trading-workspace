import { profile } from './profile'

// Стабильные id: коуч ссылается на них, смена формулировки не ломает старые ответы.
export interface Question {
  id: string
  text: string
}

export const { exec: EXEC_QUESTIONS, loss: LOSS_QUESTIONS, miss: MISS_QUESTIONS } = profile.questions

const ALL = new Map([...EXEC_QUESTIONS, ...LOSS_QUESTIONS, ...MISS_QUESTIONS].map((q) => [q.id, q.text]))

export function questionText(id: string): string {
  return ALL.get(id) ?? id
}
