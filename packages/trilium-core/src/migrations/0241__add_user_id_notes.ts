import { getSql } from "../services/sql/index.js";

export default function addUserIdToNotes() {
    const sql = getSql();

    sql.execute(/*sql*/`ALTER TABLE notes ADD COLUMN userId TEXT DEFAULT NULL`);
    sql.execute(/*sql*/`CREATE INDEX IF NOT EXISTS IDX_notes_userId ON notes (userId)`);

    console.log("Migration 241: Added userId column to notes table");
}