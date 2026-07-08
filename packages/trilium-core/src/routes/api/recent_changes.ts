import protectedSessionService from "../../services/protected_session.js";
import noteService from "../../services/notes.js";
import becca from "../../becca/becca.js";
import type { Request } from "express";
import type { RecentChangeRow } from "@triliumnext/commons";
import { getSql } from "../../services/sql/index.js";
import { getCurrentUserId } from "../../services/user_context.js";

// System note IDs that are visible to all users in recent changes
const SYSTEM_NOTE_IDS = new Set([
    "root", "_hidden", "_search", "_globalNoteMap", "_sqlConsole",
    "_llmChat", "_share", "_bulkAction", "_taskStates",
    "_taskStateNone", "_taskStateDoing", "_taskStateDone",
    "_taskStateMaybe", "_taskStateCancelled",
    "_lbRoot", "_lbAvailableLaunchers", "_lbVisibleLaunchers",
    "_options", "_help", "_etapiTokens", "_mobileRoot"
]);

// Prefix patterns for system resource notes
const SYSTEM_RESOURCE_PREFIXES = [
    "_help_", "_template_"
];

function isSystemNoteOrResource(noteId: string): boolean {
    if (SYSTEM_NOTE_IDS.has(noteId)) return true;
    return SYSTEM_RESOURCE_PREFIXES.some(prefix => noteId.startsWith(prefix));
}

function getRecentChanges(req: Request<{ ancestorNoteId: string }>) {
    const { ancestorNoteId } = req.params;
    const userId = getCurrentUserId();

    let recentChanges: RecentChangeRow[] = [];

    const sql = getSql();
    
    // Build query with STRICT userId filter for multi-user isolation
    let revisionQuery = `
        SELECT
            notes.noteId,
            notes.isDeleted AS current_isDeleted,
            notes.deleteId AS current_deleteId,
            notes.title AS current_title,
            notes.isProtected AS current_isProtected,
            notes.userId AS note_userId,
            revisions.title,
            revisions.utcDateCreated AS utcDate,
            revisions.dateCreated AS date
        FROM
            revisions
            JOIN notes USING(noteId)`;
    
    // In multi-user mode: ONLY show current user's notes + system resources
    if (userId) {
        // Strict filtering: only notes belonging to this user
        // We'll handle system resources in application-level filtering below
        revisionQuery += ` WHERE notes.userId = ?`;
    }
    
    const revisionParams = userId ? [userId] : [];
    const revisionRows = sql.getRows<RecentChangeRow>(revisionQuery, revisionParams);

    for (const revisionRow of revisionRows) {
        const note = becca.getNote(revisionRow.noteId);

        // for deleted notes, the becca note is null, and it's not possible to (easily) determine if it belongs to a subtree
        if (ancestorNoteId === "root" || note?.hasAncestor(ancestorNoteId)) {
            recentChanges.push(revisionRow);
        }
    }

    // now we need to also collect date points not represented in note revisions:
    // 1. creation for all notes (dateCreated)
    // 2. deletion for deleted notes (dateModified)
    let noteQuery = `
            SELECT
                notes.noteId,
                notes.isDeleted AS current_isDeleted,
                notes.deleteId AS current_deleteId,
                notes.title AS current_title,
                notes.isProtected AS current_isProtected,
                notes.userId AS note_userId,
                notes.title,
                notes.utcDateCreated AS utcDate,
                notes.dateCreated AS date
            FROM notes`;
    
    let deletionQuery = `
            SELECT
                notes.noteId,
                notes.isDeleted AS current_isDeleted,
                notes.deleteId AS current_deleteId,
                notes.title AS current_title,
                notes.isProtected AS current_isProtected,
                notes.userId AS note_userId,
                notes.title,
                notes.utcDateModified AS utcDate,
                notes.dateModified AS date
            FROM notes
            WHERE notes.isDeleted = 1`;
    
    // In multi-user mode: STRICT filtering - only current user's notes
    if (userId) {
        noteQuery += ` WHERE notes.userId = ?`;
        deletionQuery += ` AND notes.userId = ?`;
    }
    
    const fullQuery = `${noteQuery} UNION ALL ${deletionQuery}`;
    const noteParams = userId ? [userId, userId] : [];
    const noteRows = sql.getRows<RecentChangeRow>(fullQuery, noteParams);

    for (const noteRow of noteRows) {
        const note = becca.getNote(noteRow.noteId);

        // for deleted notes, the becca note is null, and it's not possible to (easily) determine if it belongs to a subtree
        if (ancestorNoteId === "root" || note?.hasAncestor(ancestorNoteId)) {
            recentChanges.push(noteRow);
        }
    }

    // FINAL FILTERING: In multi-user mode, ensure strict isolation
    if (userId) {
        recentChanges = recentChanges.filter(change => {
            const noteUserId = change.note_userId;
            
            // Allow if:
            // 1. Note belongs to current user
            if (noteUserId === userId) return true;
            
            // 2. Note is a system resource (visible to all)
            if (isSystemNoteOrResource(change.noteId)) return true;
            
            // Block everything else (other users' notes, legacy public notes)
            return false;
        });
    }

    recentChanges.sort((a, b) => (a.utcDate > b.utcDate ? -1 : 1));

    recentChanges = recentChanges.slice(0, Math.min(500, recentChanges.length));

    for (const change of recentChanges) {
        if (change.current_isProtected) {
            if (protectedSessionService.isProtectedSessionAvailable()) {
                change.title = protectedSessionService.decryptString(change.title) || "[protected]";
                change.current_title = protectedSessionService.decryptString(change.current_title) || "[protected]";
            } else {
                change.title = change.current_title = "[protected]";
            }
        }

        if (change.current_isDeleted) {
            const deleteId = change.current_deleteId;

            const undeletedParentBranchIds = noteService.getUndeletedParentBranchIds(change.noteId, deleteId);

            // note (and the subtree) can be undeleted if there's at least one undeleted parent (whose branch would be undeleted by this op)
            change.canBeUndeleted = undeletedParentBranchIds.length > 0;
        }
    }

    return recentChanges;
}

export default {
    getRecentChanges
};