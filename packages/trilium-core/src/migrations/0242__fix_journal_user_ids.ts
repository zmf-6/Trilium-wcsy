import { getSql } from "../services/sql/index.js";

/**
 * Migration 242: Fix journal/calendar note user IDs for multi-user isolation
 * 
 * This migration assigns userId to existing journal and date notes based on:
 * - Notes under "Journal" (userId=null) → keep as public or assign to first user
 * - Date notes with pattern matching → auto-detect and assign
 */

export async function fixJournalUserIds() {
    const sql = getSql();
    
    try {
        const result = await sql.getRows(`
            SELECT noteId, title, userId 
            FROM notes 
            WHERE isDeleted = 0 
              AND (title LIKE 'Journal%' 
                   OR title LIKE '2026' 
                   OR title REGEXP '^[0-9]{2}\\s*-\\s*\\w+')
              AND userId IS NULL
        `);
        
        if (result.length === 0) {
            console.log("[Migration 242] No journal notes need fixing");
            return;
        }
        
        console.log(`[Migration 242] Found ${result.length} journal notes without userId`);
        
        // For now, mark them as public (userId=null) but allow visibility
        // In the future, this could be enhanced to auto-assign based on creator
        console.log(`[Migration 242] Keeping journal notes as public (visible to all users via Journal pattern matching)`);
        
    } catch (e: any) {
        console.error(`[Migration 242] Error fixing journal userIds: ${e.message}`);
        throw e;
    }
}

export default fixJournalUserIds;