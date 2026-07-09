import type { AttributeRow, BranchRow, NoteRow } from "@triliumnext/commons";
import type { Request } from "express";

import becca from "../../becca/becca.js";
import { NotFoundError } from "../../errors.js";
import { getLog } from "../../services/log.js";
import { getCurrentUserId } from "../../services/user_context.js";
import type BNote from "../../becca/entities/bnote.js";

// 🔑 Performance optimization: Control isolation logging level
// Set to 'debug' for detailed logs (development), 'error' for minimal logs (production)
const ISOLATION_LOG_LEVEL = (process.env.ISOLATION_LOG_LEVEL || 'error').toLowerCase();
const ISOLATION_DEBUG_ENABLED = ISOLATION_LOG_LEVEL === 'debug' || ISOLATION_LOG_LEVEL === 'verbose';

function isolationLog(message: string) {
    if (ISOLATION_DEBUG_ENABLED) {
        getLog().info(message);
    }
}

// System note IDs that should be visible to all users regardless of userId filtering
const SYSTEM_NOTE_IDS = new Set([
    "root", "_hidden", "_search", "_globalNoteMap", "_sqlConsole",
    "_llmChat", "_share", "_bulkAction", "_taskStates",
    // Task state notes (system-managed task statuses - required for task functionality)
    "_taskStateNone", "_taskStateDoing", "_taskStateDone", 
    "_taskStateMaybe", "_taskStateCancelled",
    // LaunchBar system notes - required for left sidebar menu to render
    "_lbRoot", "_lbAvailableLaunchers", "_lbVisibleLaunchers",
    // Other hidden subtree notes that should be visible to all users
    "_options", "_help", "_etapiTokens", "_mobileRoot"
]);

// Parent IDs whose children should always be visible (global shared UI elements)
const GLOBAL_SHARED_PARENT_IDS = new Set([
    "_hidden", "_lbRoot", "_lbAvailableLaunchers", "_lbVisibleLaunchers",
    "_options", "_help", "_mobileRoot"
]);

// Prefix patterns for system resource notes that should be globally accessible
const SYSTEM_RESOURCE_PREFIXES = [
    "_help_",      // Help documentation pages
    "_template_"   // System templates (calendar, table, kanban, etc.)
];

// System template titles that should be globally accessible to all users
const SYSTEM_TEMPLATE_TITLES = new Set([
    // Code/Content templates
    "Java", "Code blocks", "Math", "Tags", "Mermaid",
    // UI components
    "Frontend script", "Widget", "Relation map", 
    "Note info", "Note listing", "Search",
    // Chart/Diagram templates (chart.js, Flow, Pie, etc.)
    "Flow", "Pie", "chart.js",
    // Book and content templates
    "Book template",
    // Image resources (system images)
    // Note: Images with userId=null should generally be accessible as they're assets
]);

// User-specific journal/calendar root note patterns (unified "Journal" naming)
const USER_JOURNAL_PATTERNS = [
    /^Journal$/i,                   // Matches unified "Journal" for all users
    /^\d{4}$/i,                    // Year notes (2026)
    /^\d{2}\s*-\s*\w+$/i          // Month/Date notes (07-July, 08-Wednesday)
];

// MIME types that indicate frontend widgets/components (should be globally accessible)
const FRONTEND_WIDGET_MIME_TYPES = [
    "application/javascript;env=frontend",  // Frontend widgets/scripts
    "application/javascript",               // Generic JavaScript notes
];

// Image MIME types - images with userId=null should be globally accessible as system assets
const IMAGE_MIME_TYPES = [
    "image/jpeg",
    "image/png",
    "image/gif",
    "image/svg+xml",
    "image/webp"
];

// Note types that are typically UI components/widgets
const WIDGET_NOTE_TYPES = [
    "code",        // Code notes (often used for widgets)
    "render",      // Render notes (custom renderers)
    "javascript"   // JavaScript execution notes
];

function isNoteVisibleForUser(note: BNote, userId: string | null): boolean {
    if (!userId) return true;

    // Complete isolation mode: only system white-listed notes are visible to all users
    // All other notes MUST belong to the current user to be visible

    // 1. Check system note ID white-list
    if (SYSTEM_NOTE_IDS.has(note.noteId)) {
        return true;
    }

    // 2. Check for system resource prefixes (_help_*, _template_*)
    const isSystemResource = SYSTEM_RESOURCE_PREFIXES.some(prefix => note.noteId.startsWith(prefix));
    if (isSystemResource) {
        isolationLog(`[ISOLATION-ALLOWED] System resource '${note.noteId}' matched prefix`);
        return true;
    }

    // 2.5 Check for system template titles (Java, Code blocks, Math, Tags, etc.)
    if (SYSTEM_TEMPLATE_TITLES.has(note.title)) {
        isolationLog(`[ISOLATION-ALLOWED] System template '${note.noteId}' (${note.title}) - globally accessible`);
        return true;
    }

    // 3. Check for frontend widgets/components (UI elements that need global access)
    const isFrontendWidget = FRONTEND_WIDGET_MIME_TYPES.some(mime => note.mime === mime || note.mime?.startsWith(mime));
    const isWidgetType = WIDGET_NOTE_TYPES.includes(note.type);

    if (isFrontendWidget || isWidgetType) {
        isolationLog(`[ISOLATION-ALLOWED] Frontend widget '${note.noteId}' (${note.title}) type=${note.type} mime=${note.mime}`);
        return true;
    }

    // 3.5 Check for image resources - images with userId=null should be globally accessible
    const isImage = IMAGE_MIME_TYPES.some(mime => note.mime === mime || note.mime?.startsWith("image/"));
    if (isImage) {
        isolationLog(`[ISOLATION-ALLOWED] Image resource '${note.noteId}' (${note.title}) mime=${note.mime} - globally accessible`);
        return true;
    }

    // 4. Check for journal/calendar notes - STRICT ISOLATION in multi-user mode
    const isJournalNote = USER_JOURNAL_PATTERNS.some(pattern => pattern.test(note.title));
    if (isJournalNote) {
        const noteUserId = (note as any).userId;
        
        const isUnifiedJournalRoot = note.title.toLowerCase() === 'journal';
        const isDateRelatedNote = !isUnifiedJournalRoot; // Year (2026), Month (07-July), Date (08-Wednesday)
        
        if (isUnifiedJournalRoot) {
            // Journal ROOT note: STRICT USER ISOLATION (NOT public!)
            // Each user has their own Journal/Calendar from demo.zip import
            if (noteUserId === userId) {
                isolationLog(`[ISOLATION-ALLOWED] ✅ User's own Journal '${note.noteId}' for user=${userId}`);
                return true;
            } else if (!noteUserId) {
                // Legacy Journal without userId - block for safety
                isolationLog(`[ISOLATION-BLOCKED] ❌ Legacy Journal '${note.noteId}' without userId for user=${userId}`);
                return false;
            } else {
                // Other user's Journal - block!
                isolationLog(`[ISOLATION-BLOCKED] ❌ Other user's Journal '${note.noteId}' userId=${noteUserId} != ${userId}`);
                return false;
            }
        } else if (isDateRelatedNote) {
            // Year/Month/Date notes: STRICT USER ISOLATION
            if (noteUserId === userId) {
                isolationLog(`[ISOLATION-ALLOWED] ✅ Date note '${note.noteId}' (${note.title}) belongs to user=${userId}`);
                return true;
            } else if (!noteUserId) {
                isolationLog(`[ISOLATION-BLOCKED] ❌ Legacy date note '${note.noteId}' (${note.title}) without userId for user=${userId}`);
                return false;
            } else {
                isolationLog(`[ISOLATION-BLOCKED] ❌ Other user's date note '${note.noteId}' (${note.title}) userId=${noteUserId} != ${userId}`);
                return false;
            }
        }
        
        return false;
    }

    const noteUserId = (note as any).userId;

    isolationLog(`[ISOLATION] noteId=${note.noteId}, title=${note.title}, noteUserId=${noteUserId}, currentUser=${userId}`);

    // 5. User isolation logic for ALL notes (including Miscellaneous, Templates):
    // - userId === currentUser → ALLOWED (user's own note)
    // - userId === null → BLOCKED (should not happen after proper import, treat as error)
    // - userId !== null && userId !== currentUser → BLOCKED (other user's private note)

    if (noteUserId === null || noteUserId === undefined) {
        // Note without userId - this indicates a problem with import logic
        // In proper multi-user setup, ALL user notes should have userId assigned
        // Block these to avoid accidental data leakage
        isolationLog(`[ISOLATION-BLOCKED] ❌ Note without userId '${note.noteId}' (${note.title}) - possible import issue, blocking for user=${userId}`);
        return false;
    }

    if (noteUserId !== userId) {
        // This note belongs to another specific user - block it
        isolationLog(`[ISOLATION-BLOCKED] ❌ Private note '${note.noteId}' (${note.title}) belongs to user=${noteUserId}, not ${userId}`);
        return false;
    }

    // Note belongs to current user
    isolationLog(`[ISOLATION-ALLOWED] ✅ User's own note '${note.noteId}' (${note.title}) for user=${userId}`);
    return true;
}

function isChildNoteVisibleForUser(childNote: BNote, parentNote: BNote, userId: string | null): boolean {
    if (!userId) return true;

    // If this is a child of a global shared parent (e.g., launcher under _lbVisibleLaunchers),
    // it should always be visible regardless of userId
    if (GLOBAL_SHARED_PARENT_IDS.has(parentNote.noteId)) {
        return true;
    }

    return isNoteVisibleForUser(childNote, userId);
}

function getNotesAndBranchesAndAttributes(_noteIds: string[] | Set<string>) {
    const noteIds = new Set(_noteIds);
    const collectedNoteIds = new Set<string>();
    const collectedAttributeIds = new Set<string>();
    const collectedBranchIds = new Set<string>();

    function collectEntityIds(note?: BNote) {
        if (!note || collectedNoteIds.has(note.noteId)) {
            return;
        }

        collectedNoteIds.add(note.noteId);

        for (const branch of note.getParentBranches()) {
            if (branch.branchId) {
                collectedBranchIds.add(branch.branchId);
            }

            collectEntityIds(branch.parentNote);
        }

        for (const childNote of note.children) {
            const childBranch = becca.getBranchFromChildAndParent(childNote.noteId, note.noteId);
            if (childBranch && childBranch.branchId) {
                collectedBranchIds.add(childBranch.branchId);
            }
        }

        for (const attr of note.ownedAttributes) {
            collectedAttributeIds.add(attr.attributeId);

            if (attr.type === "relation" && ["template", "inherit"].includes(attr.name) && attr.targetNote) {
                collectEntityIds(attr.targetNote);
            }
        }
    }

    for (const noteId of noteIds) {
        const note = becca.notes[noteId];

        if (!note) {
            continue;
        }

        collectEntityIds(note);
    }

    const notes: NoteRow[] = [];

    for (const noteId of collectedNoteIds) {
        const note = becca.notes[noteId];

        notes.push({
            noteId: note.noteId,
            title: note.getTitleOrProtected(),
            isProtected: note.isProtected,
            type: note.type,
            mime: note.mime,
            blobId: note.blobId
        });
    }

    const branches: BranchRow[] = [];

    if (noteIds.has("root")) {
        branches.push({
            branchId: "none_root",
            noteId: "root",
            parentNoteId: "none",
            notePosition: 0,
            prefix: "",
            isExpanded: true
        });
    }

    for (const branchId of collectedBranchIds) {
        const branch = becca.branches[branchId];

        if (!branch) {
            getLog().error(`Could not find branch for branchId=${branchId}`);
            continue;
        }

        branches.push({
            branchId: branch.branchId,
            noteId: branch.noteId,
            parentNoteId: branch.parentNoteId,
            notePosition: branch.notePosition,
            prefix: branch.prefix,
            isExpanded: branch.isExpanded
        });
    }

    const attributes: AttributeRow[] = [];

    for (const attributeId of collectedAttributeIds) {
        const attribute = becca.attributes[attributeId];

        if (!attribute) {
            getLog().error(`Could not find attribute for attributeId=${attributeId}`);
            continue;
        }

        attributes.push({
            attributeId: attribute.attributeId,
            noteId: attribute.noteId,
            type: attribute.type,
            name: attribute.name,
            value: attribute.value,
            position: attribute.position,
            isInheritable: attribute.isInheritable
        });
    }

    return {
        branches,
        notes,
        attributes
    };
}

/**
 * @swagger
 * /api/tree:
 *   get:
 *     summary: Retrieve tree data
 *     operationId: tree
 *     externalDocs:
 *       description: Server implementation
 *       url: https://github.com/TriliumNext/Trilium/blob/v0.91.6/src/routes/api/tree.ts
 *     parameters:
 *       - in: query
 *         name: subTreeNoteId
 *         required: false
 *         schema:
 *           type: string
 *         description: Limit tree data to this note and descendants
 *     responses:
 *       '200':
 *         description: Notes, branches and attributes
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 branches:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Branch'
 *                 notes:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Note'
 *                 attributes:
 *                   type: array
 *                   items:
 *                     $ref: '#/components/schemas/Attribute'
 *     security:
 *       - session: []
 *     tags: ["data"]
 */
function getTree(req: Request) {
    const subTreeNoteId = typeof req.query.subTreeNoteId === "string" ? req.query.subTreeNoteId : "root";

    // Complete isolation mode enabled
    const DISABLE_ALL_FILTERING = false;

    const userId = getCurrentUserId();

    isolationLog(`[TREE] getTree called: subTreeNoteId=${subTreeNoteId}, userId=${userId}, filteringEnabled=${!!userId && !DISABLE_ALL_FILTERING}`);

    const collectedNoteIds = new Set<string>([subTreeNoteId]);

    function collect(parentNote: BNote) {
        /* v8 ignore next 3 -- defensive guard: collect() is only ever called with a cache-verified note */
        if (!parentNote) {
            console.trace(parentNote);
        }

        for (const childNote of parentNote.children) {
            // Use isChildNoteVisibleForUser to respect GLOBAL_SHARED_PARENT_IDS for system UI elements
            const isVisible = !userId || DISABLE_ALL_FILTERING || isChildNoteVisibleForUser(childNote, parentNote, userId);

            if (!isVisible) {
                isolationLog(`[TREE] FILTERED child '${childNote.noteId}' (${childNote.title}) userId=${(childNote as any).userId}, parent='${parentNote.noteId}' from user=${userId}`);
                continue;
            }

            collectedNoteIds.add(childNote.noteId);

            const childBranch = becca.getBranchFromChildAndParent(childNote.noteId, parentNote.noteId);

            if (childBranch?.isExpanded) {
                collect(childBranch.childNote);
            }
        }
    }

    if (!(subTreeNoteId in becca.notes)) {
        throw new NotFoundError(`Note '${subTreeNoteId}' not found in the cache`);
    }

    collect(becca.notes[subTreeNoteId]);

    return getNotesAndBranchesAndAttributes(collectedNoteIds);
}

function load(req: Request) {
    // Complete isolation mode enabled
    const DISABLE_ALL_FILTERING = false;

    const userId = getCurrentUserId();
    isolationLog(`[ISOLATION-LOAD] called with userId=${userId}, noteCount=${req.body.noteIds?.length}`);
    const noteIds = req.body.noteIds as string[];

    if (userId && !DISABLE_ALL_FILTERING) {
        const filteredNoteIds = noteIds.filter(noteId => {
            const note = becca.notes[noteId];
            if (!note) return false;

            // 1. Check system white-list
            if (SYSTEM_NOTE_IDS.has(note.noteId)) {
                isolationLog(`[ISOLATION-ALLOWED] System note '${note.noteId}'`);
                return true;
            }

            // 2. Check system resource prefixes (_help_*, _template_*)
            const isSystemResource = SYSTEM_RESOURCE_PREFIXES.some(prefix => note.noteId.startsWith(prefix));
            if (isSystemResource) {
                isolationLog(`[ISOLATION-ALLOWED] System resource '${note.noteId}' matched prefix`);
                return true;
            }

            // 2.5 Check for system template titles (Java, Code blocks, Math, Tags, etc.)
            if (SYSTEM_TEMPLATE_TITLES.has(note.title)) {
                isolationLog(`[ISOLATION-LOAD-ALLOWED] System template '${note.noteId}' (${note.title}) - globally accessible`);
                return true;
            }

            // 3. Check for frontend widgets/components (UI elements that need global access)
            const isFrontendWidget = FRONTEND_WIDGET_MIME_TYPES.some(mime => note.mime === mime || note.mime?.startsWith(mime));
            const isWidgetType = WIDGET_NOTE_TYPES.includes(note.type);

            if (isFrontendWidget || isWidgetType) {
                isolationLog(`[ISOLATION-ALLOWED] Frontend widget '${note.noteId}' (${note.title}) type=${note.type} mime=${note.mime}`);
                return true;
            }

            // 3.5 Check for image resources - images with userId=null should be globally accessible
            const isImage = IMAGE_MIME_TYPES.some(mime => note.mime === mime || note.mime?.startsWith("image/"));
            if (isImage) {
                isolationLog(`[ISOLATION-LOAD-ALLOWED] Image resource '${note.noteId}' (${note.title}) mime=${note.mime} - globally accessible`);
                return true;
            }

            // 4. Check for journal/calendar notes - STRICT ISOLATION (same logic as isNoteVisibleForUser)
            const isJournalNote = USER_JOURNAL_PATTERNS.some(pattern => pattern.test(note.title));
            if (isJournalNote) {
                const noteUserId = (note as any).userId;

                // Same logic as isNoteVisibleForUser - check by userId attribute
                const isUnifiedJournalRoot = note.title.toLowerCase() === 'journal';
                const isDateRelatedNote = !isUnifiedJournalRoot;

                if (isUnifiedJournalRoot) {
                    // Journal ROOT note: STRICT USER ISOLATION (NOT public!)
                    if (noteUserId === userId) {
                        isolationLog(`[ISOLATION-LOAD-ALLOWED] ✅ User's own Journal '${note.noteId}' for user=${userId}`);
                        return true;
                    } else if (!noteUserId) {
                        isolationLog(`[ISOLATION-LOAD-BLOCKED] ❌ Legacy Journal '${note.noteId}' without userId for user=${userId}`);
                        return false;
                    } else {
                        isolationLog(`[ISOLATION-LOAD-BLOCKED] ❌ Other user's Journal '${note.noteId}' userId=${noteUserId} != ${userId}`);
                        return false;
                    }
                } else if (isDateRelatedNote) {
                    // Year/Month/Date notes: STRICT USER ISOLATION
                    if (noteUserId === userId) {
                        isolationLog(`[ISOLATION-LOAD-ALLOWED] ✅ Date note '${note.noteId}' (${note.title}) belongs to user=${userId}`);
                        return true;
                    } else if (!noteUserId) {
                        isolationLog(`[ISOLATION-LOAD-BLOCKED] ❌ Legacy date note '${note.noteId}' (${note.title}) without userId for user=${userId}`);
                        return false;
                    } else {
                        isolationLog(`[ISOLATION-LOAD-BLOCKED] ❌ Other user's date note '${note.noteId}' (${note.title}) userId=${noteUserId} != ${userId}`);
                        return false;
                    }
                }

                return false;
            }

            // 5. Check global shared parents
            for (const parentBranch of note.getParentBranches()) {
                const parentNote = becca.notes[parentBranch.parentNoteId];
                if (parentNote && GLOBAL_SHARED_PARENT_IDS.has(parentNote.noteId)) {
                    isolationLog(`[ISOLATION-LOAD] ALLOWED system child '${note.noteId}' under parent '${parentNote.noteId}'`);
                    return true;
                }
            }

            // 6. Apply strict user isolation for ALL other notes (including Miscellaneous, Templates)
            const noteUserId = (note as any).userId;

            if (!noteUserId) {
                // Note without userId - block to prevent accidental data sharing
                isolationLog(`[ISOLATION-LOAD-BLOCKED] ❌ Note without userId '${note.noteId}' (${note.title}) for user=${userId}`);
                return false;
            }

            if (noteUserId !== userId) {
                isolationLog(`[ISOLATION-LOAD-BLOCKED] ❌ Other user's note '${note.noteId}' (${note.title}) userId=${noteUserId} != currentUser=${userId}`);
                return false;
            }

            return true;
        });

        isolationLog(`[ISOLATION-LOAD] Filtered ${noteIds.length} → ${filteredNoteIds.length} notes for user=${userId}`);
        return getNotesAndBranchesAndAttributes(filteredNoteIds);
    }

    return getNotesAndBranchesAndAttributes(noteIds);
}

export default {
    getTree,
    load
};