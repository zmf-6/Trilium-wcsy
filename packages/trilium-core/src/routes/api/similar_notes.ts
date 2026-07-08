import { SimilarNoteResponse } from "@triliumnext/commons";
import type { Request } from "express";

import becca from "../../becca/becca.js";
import similarity from "../../becca/similarity.js";
import { getCurrentUserId } from "../../services/user_context.js";

// System note IDs visible in similar notes for all users
const SYSTEM_NOTE_IDS = new Set([
    "root", "_hidden", "_search", "_globalNoteMap", "_sqlConsole",
    "_llmChat", "_share", "_bulkAction", "_taskStates",
    "_taskStateNone", "_taskStateDoing", "_taskStateDone",
    "_taskStateMaybe", "_taskStateCancelled",
    "_lbRoot", "_lbAvailableLaunchers", "_lbVisibleLaunchers",
    "_options", "_help", "_etapiTokens", "_mobileRoot"
]);

function isSystemNoteOrResource(noteId: string): boolean {
    return SYSTEM_NOTE_IDS.has(noteId) || 
           noteId.startsWith("_help_") || 
           noteId.startsWith("_template_");
}

async function getSimilarNotes(req: Request<{ noteId: string }>) {
    const noteId = req.params.noteId;
    const userId = getCurrentUserId();
    
    becca.getNoteOrThrow(noteId);

    let similarNotes = await similarity.findSimilarNotes(noteId);
    
    // 🔑 Filter similar notes by userId in multi-user mode to prevent cross-user recommendations
    if (userId) {
        similarNotes = similarNotes.filter((similarNote) => {
            const note = becca.getNote(similarNote.noteId);
            if (!note) return false;
            
            const noteUserId = (note as any).userId;
            
            // Only recommend notes that belong to current user OR system resources
            if (noteUserId === userId) return true;
            if (!noteUserId && isSystemNoteOrResource(similarNote.noteId)) return true;
            
            // Block recommendations of other users' private notes
            return false;
        });
    }

    return (similarNotes satisfies SimilarNoteResponse);
}

export default {
    getSimilarNotes
};