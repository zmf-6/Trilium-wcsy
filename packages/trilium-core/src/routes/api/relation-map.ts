import type { Request } from "express";
import becca from "../../becca/becca.js";
import { RelationMapPostResponse } from "@triliumnext/commons";
import { getSql } from "../../services/sql/index.js";
import { getCurrentUserId } from "../../services/user_context.js";

// System note IDs visible in relation map for all users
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

function getRelationMap(req: Request) {
    const { relationMapNoteId, noteIds } = req.body;
    const userId = getCurrentUserId();

    const resp: RelationMapPostResponse = {
        // noteId => title
        noteTitles: {},
        relations: [],
        // relation name => inverse relation name
        inverseRelations: {
            internalLink: "internalLink"
        }
    };

    if (!Array.isArray(noteIds) || noteIds.length === 0) {
        return resp;
    }

    const questionMarks = noteIds.map((_noteId) => "?").join(",");

    const relationMapNote = becca.getNoteOrThrow(relationMapNoteId);

    const displayRelationsVal = relationMapNote.getLabelValue("displayRelations");
    const displayRelations = !displayRelationsVal ? [] : displayRelationsVal.split(",").map((token) => token.trim());

    const hideRelationsVal = relationMapNote.getLabelValue("hideRelations");
    const hideRelations = !hideRelationsVal ? [] : hideRelationsVal.split(",").map((token) => token.trim());

    const foundNoteIds = getSql().getColumn<string>(/*sql*/`SELECT noteId FROM notes WHERE isDeleted = 0 AND noteId IN (${questionMarks})`, noteIds);
    
    // 🔑 Filter notes by userId in multi-user mode to prevent cross-user data exposure
    let filteredNoteIds = foundNoteIds;
    if (userId) {
        filteredNoteIds = foundNoteIds.filter(noteId => {
            const note = becca.getNote(noteId);
            if (!note) return false;
            
            const noteUserId = (note as any).userId;
            
            // Only include if:
            // 1. Note belongs to current user
            if (noteUserId === userId) return true;
            
            // 2. Note is a system resource
            if (!noteUserId && isSystemNoteOrResource(noteId)) return true;
            
            // Block other users' notes
            return false;
        });
    }
    
    const notes = becca.getNotes(filteredNoteIds);

    for (const note of notes) {
        resp.noteTitles[note.noteId] = note.title;

        let relations = note
            .getRelations()
            .filter((relation) => !relation.isAutoLink() || displayRelations.includes(relation.name))
            .filter((relation) => (displayRelations.length > 0 ? displayRelations.includes(relation.name) : !hideRelations.includes(relation.name)))
            .filter((relation) => noteIds.includes(relation.value));
        
        // Additional filtering: ensure relation targets also belong to current user
        if (userId) {
            relations = relations.filter((relation) => {
                const targetNote = becca.getNote(relation.value);
                if (!targetNote) return false;
                
                const targetUserId = (targetNote as any).userId;
                return targetUserId === userId || 
                       (!targetUserId && isSystemNoteOrResource(relation.value));
            });
        }

        resp.relations = resp.relations.concat(
            relations.map((relation) => ({
                attributeId: relation.attributeId,
                sourceNoteId: relation.noteId,
                targetNoteId: relation.value,
                name: relation.name
            }))
        );

        for (const relationDefinition of note.getRelationDefinitions()) {
            const def = relationDefinition.getDefinition();

            if (def.inverseRelation) {
                resp.inverseRelations[relationDefinition.getDefinedName()] = def.inverseRelation;
                resp.inverseRelations[def.inverseRelation] = relationDefinition.getDefinedName();
            }
        }
    }

    return resp;
}

export default {
    getRelationMap
};