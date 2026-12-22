// Рисунки Replay — в отдельной базе IndexedDB: журнал, синк и экспорт ZIP их не видят.
import Dexie, { type EntityTable } from 'dexie'
import type { Drawing } from './drawings'

class ReplayDB extends Dexie {
  drawings!: EntityTable<Drawing, 'id'>
  constructor() {
    super('tj-replay')
    this.version(1).stores({ drawings: 'id, sym' })
  }
}

const rdb = new ReplayDB()

export const loadDrawings = (sym: string) => rdb.drawings.where('sym').equals(sym).toArray()
export const saveDrawing = (d: Drawing) => rdb.drawings.put(d)
export const deleteDrawing = (id: string) => rdb.drawings.delete(id)
