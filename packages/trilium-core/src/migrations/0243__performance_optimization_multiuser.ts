import { getSql } from "../services/sql/index.js";

/**
 * Migration 243: Performance optimization for multi-user support
 * 
 * This migration adds:
 * 1. Indexes for userId on key tables to speed up multi-user queries
 * 2. Composite indexes for common query patterns (tree loading, note filtering)
 */
export default function performanceOptimizationForMultiUser() {
    const sql = getSql();

    // 1. Ensure notes table has userId index (should exist from migration 241, but verify)
    sql.execute(/*sql*/`
        CREATE INDEX IF NOT EXISTS IDX_notes_userId 
        ON notes (userId)
    `);

    // 2. Add composite index for tree loading: filter by parent + isDeleted + userId pattern
    // This optimizes the most common query: "get children of X that belong to current user"
    sql.execute(/*sql*/`
        CREATE INDEX IF NOT EXISTS IDX_branches_parentNoteId_isDeleted_notePosition 
        ON branches (parentNoteId, isDeleted, notePosition)
    `);

    // 3. Add index for attributes lookup by name+value (used in calendar root finding)
    sql.execute(/*sql*/`
        CREATE INDEX IF NOT EXISTS IDX_attributes_name_value 
        ON attributes (name, value)
    `);

    // 4. Add covering index for notes with userId filtering (common in multi-user mode)
    // This helps queries like: SELECT * FROM notes WHERE userId = ? AND isDeleted = 0
    sql.execute(/*sql*/`
        CREATE INDEX IF NOT EXISTS IDX_notes_userId_isDeleted 
        ON notes (userId, isDeleted)
    `);

    console.log("Migration 243: Added performance indexes for multi-user support");
}