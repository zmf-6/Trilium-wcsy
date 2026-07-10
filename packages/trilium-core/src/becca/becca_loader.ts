import type { AttributeRow, BranchRow, EtapiTokenRow, NoteRow, OptionRow } from "@triliumnext/commons";
import eventService from "../services/events";

import entityConstructor from "../becca/entity_constructor.js";
import { getLog } from "../services/log.js";
import { dbReady } from "../services/sql_init.js";
import ws from "../services/ws.js";
import becca from "./becca.js";
import type AbstractBeccaEntity from "./entities/abstract_becca_entity.js";
import BAttribute from "./entities/battribute.js";
import BBranch from "./entities/bbranch.js";
import BEtapiToken from "./entities/betapi_token.js";
import BNote from "./entities/bnote.js";
import BOption from "./entities/boption.js";
import { getSql } from "../services/sql";
import { getContext } from "../services/context.js";

const LOAD_STRATEGY = {
    CRITICAL_SYSTEM_NOTES: new Set([
        "root", "_hidden", "_search", "_globalNoteMap",
        "_sqlConsole", "_llmChat", "_share", "_bulkAction",
        "_lbRoot", "_lbAvailableLaunchers", "_lbVisibleLaunchers",
        "_lbMobileRoot", "_lbMobileAvailableLaunchers", "_lbMobileVisibleLaunchers",
        "_taskStateNone", "_taskStateDoing", "_taskStateDone",
        "_taskStateMaybe", "_taskStateCancelled", "_options",
        "_backendLog", "_customDictionary", "_userHidden", "_taskStates", "_help"
    ]),
    
    SYSTEM_PREFIXES: ["_help_", "_template_", "_lb", "_options", "_lbTpl"],
    
    GLOBAL_OPTION_NAMES: new Set([
        "locale", "formattingLocale", "syncServerHost",
        "dailyBackupEnabled", "experimentalFeatures"
    ])
};

let currentLoadedUserId: string | null = null;

export function getCurrentLoadedUserId(): string | null {
    return currentLoadedUserId;
}

export const beccaLoaded = new Promise<void>(async (res, rej) => {
    const { initStartupOptions } = await import("../services/options_init.js");

    dbReady.then(() => {
        getContext().init(() => {
            loadLazy();
            getSql().transactional(() => initStartupOptions());
            res();
        });
    });
});

function load() {
    const start = Date.now();
    becca.reset();

    const sql = getSql();
    sql.disableSlowQueryLogging(() => {
        for (const row of sql.getRawRows(/*sql*/`SELECT noteId, title, type, mime, isProtected, blobId, dateCreated, dateModified, utcDateCreated, utcDateModified, userId FROM notes WHERE isDeleted = 0`)) {
            new BNote().update(row).init();
        }

        const branchRows = sql.getRawRows<BranchRow>(/*sql*/`SELECT branchId, noteId, parentNoteId, prefix, notePosition, isExpanded, utcDateModified FROM branches WHERE isDeleted = 0`);
        branchRows.sort((a, b) => (a.notePosition || 0) - (b.notePosition || 0));

        for (const row of branchRows) {
            new BBranch().update(row).init();
        }

        for (const row of sql.getRawRows<AttributeRow>(/*sql*/`SELECT attributeId, noteId, type, name, value, isInheritable, position, utcDateModified FROM attributes WHERE isDeleted = 0`)) {
            new BAttribute().update(row).init();
        }

        for (const row of sql.getRows<OptionRow>(/*sql*/`SELECT name, value, isSynced, utcDateModified, userId FROM options`)) {
            new BOption(row);
        }

        for (const row of sql.getRows<EtapiTokenRow>(/*sql*/`SELECT etapiTokenId, name, tokenHash, utcDateCreated, utcDateModified FROM etapi_tokens WHERE isDeleted = 0`)) {
            new BEtapiToken(row);
        }

    });

    for (const noteId in becca.notes) {
        becca.notes[noteId].sortParents();
    }

    becca.loaded = true;

    getLog().info(`Becca (note cache) load took ${Date.now() - start}ms`);
}

export function loadLazy(userId?: string) {
    const start = Date.now();
    becca.reset();
    currentLoadedUserId = userId || null;

    const sql = getSql();
    sql.disableSlowQueryLogging(() => {
        const systemNoteIds = Array.from(LOAD_STRATEGY.CRITICAL_SYSTEM_NOTES);
        const systemNotes = sql.getRawRows(
            `SELECT noteId, title, type, mime, isProtected, blobId, dateCreated, dateModified, utcDateCreated, utcDateModified, userId FROM notes WHERE noteId IN (${systemNoteIds.map(() => '?').join(',')}) AND isDeleted = 0`,
            systemNoteIds
        );

        for (const row of systemNotes) {
            new BNote().update(row).init();
        }

        const systemResourceNotes = sql.getRawRows(
            `SELECT noteId, title, type, mime, isProtected, blobId, dateCreated, dateModified, utcDateCreated, utcDateModified, userId FROM notes WHERE (noteId LIKE '_help_%' OR noteId LIKE '_template_%' OR noteId LIKE '_lb%' OR noteId LIKE '_options%' OR noteId LIKE '_lbTpl%') AND isDeleted = 0`
        );

        for (const row of systemResourceNotes) {
            new BNote().update(row).init();
        }

        const globalOptions = sql.getRows<OptionRow>(
            `SELECT name, value, isSynced, utcDateModified, userId FROM options WHERE userId IS NULL`
        );

        for (const row of globalOptions) {
            new BOption(row);
        }

        if (userId) {
            const userRootNotes = sql.getRawRows(
                `SELECT n.noteId, n.title, n.type, n.mime, n.isProtected, n.blobId, n.dateCreated, n.dateModified, n.utcDateCreated, n.utcDateModified, n.userId 
                 FROM notes n 
                 INNER JOIN branches b ON n.noteId = b.noteId 
                 WHERE n.userId = ? AND b.parentNoteId = 'root' AND n.isDeleted = 0 AND b.isDeleted = 0`,
                [userId]
            );

            for (const row of userRootNotes) {
                new BNote().update(row).init();
            }

            const userOptions = sql.getRows<OptionRow>(
                `SELECT name, value, isSynced, utcDateModified, userId FROM options WHERE userId = ?`,
                [userId]
            );

            for (const row of userOptions) {
                new BOption(row);
            }

            const recentNotes = sql.getRawRows(
                `SELECT n.noteId, n.title, n.type, n.mime, n.isProtected, n.blobId, n.dateCreated, n.dateModified, n.utcDateCreated, n.utcDateModified, n.userId 
                 FROM notes n 
                 WHERE n.userId = ? AND n.isDeleted = 0 
                 ORDER BY n.utcDateModified DESC 
                 LIMIT 20`,
                [userId]
            );

            for (const row of recentNotes) {
                if (!becca.notes[row.noteId]) {
                    new BNote().update(row).init();
                }
            }
        }

        const loadedNoteIds = Object.keys(becca.notes);

        if (loadedNoteIds.length > 0) {
            const branches = sql.getRawRows<BranchRow>(
                `SELECT branchId, noteId, parentNoteId, prefix, notePosition, isExpanded, utcDateModified 
                 FROM branches WHERE 
                 (noteId IN (${loadedNoteIds.map(() => '?').join(',')}) OR 
                 parentNoteId IN (${loadedNoteIds.map(() => '?').join(',')})) AND 
                 isDeleted = 0`,
                [...loadedNoteIds, ...loadedNoteIds]
            );

            branches.sort((a, b) => (a.notePosition || 0) - (b.notePosition || 0));

            for (const row of branches) {
                new BBranch().update(row).init();
            }

            const attributes = sql.getRawRows<AttributeRow>(
                `SELECT attributeId, noteId, type, name, value, isInheritable, position, utcDateModified 
                 FROM attributes WHERE 
                 noteId IN (${loadedNoteIds.map(() => '?').join(',')}) AND 
                 isDeleted = 0`,
                loadedNoteIds
            );

            for (const row of attributes) {
                new BAttribute().update(row).init();
            }
        }

        for (const row of sql.getRows<EtapiTokenRow>(/*sql*/`SELECT etapiTokenId, name, tokenHash, utcDateCreated, utcDateModified FROM etapi_tokens WHERE isDeleted = 0`)) {
            new BEtapiToken(row);
        }
    });

    for (const noteId in becca.notes) {
        becca.notes[noteId].sortParents();
    }

    becca.loaded = true;

    const loadTime = Date.now() - start;
    getLog().info(`[LAZY-LOAD] Becca lazy load completed in ${loadTime}ms`);
    getLog().info(`[LAZY-LOAD] Loaded ${Object.keys(becca.notes).length} notes, ${Object.keys(becca.branches).length} branches for user: ${userId || 'system-only'}`);
}

export function reloadForUser(userId: string, reason: string = "user switched") {
    getLog().info(`[LAZY-LOAD] Reloading becca for user: ${userId}, reason: ${reason}`);
    loadLazy(userId);
    ws.reloadFrontend(reason);
}

export function clearUserCache() {
    getLog().info(`[LAZY-LOAD] Clearing user cache, current user was: ${currentLoadedUserId}`);
    currentLoadedUserId = null;
}

function reload(reason: string) {
    load();

    ws.reloadFrontend(reason || "becca reloaded");
}

eventService.subscribeBeccaLoader([eventService.ENTITY_CHANGE_SYNCED], ({ entityName, entityRow }) => {
    if (!becca.loaded) {
        return;
    }

    if (["notes", "branches", "attributes", "etapi_tokens", "options"].includes(entityName)) {
        const EntityClass = entityConstructor.getEntityFromEntityName(entityName);
        const primaryKeyName = EntityClass.primaryKeyName;

        let beccaEntity = becca.getEntity(entityName, entityRow[primaryKeyName]);

        if (beccaEntity) {
            beccaEntity.updateFromRow(entityRow);
        } else {
            beccaEntity = new EntityClass() as AbstractBeccaEntity<AbstractBeccaEntity<any>>;
            beccaEntity.updateFromRow(entityRow);
            beccaEntity.init();
        }
    }

    postProcessEntityUpdate(entityName, entityRow);
});

eventService.subscribeBeccaLoader(eventService.ENTITY_CHANGED, ({ entityName, entity }) => {
    if (!becca.loaded) {
        return;
    }

    postProcessEntityUpdate(entityName, entity);
});

/**
 * This gets run on entity being created or updated.
 *
 * @param entityName
 * @param entityRow - can be a becca entity (change comes from this trilium instance) or just a row (from sync).
 *                    It should be therefore treated as a row.
 */
function postProcessEntityUpdate(entityName: string, entityRow: any) {
    if (entityName === "notes") {
        noteUpdated(entityRow);
    } else if (entityName === "branches") {
        branchUpdated(entityRow);
    } else if (entityName === "attributes") {
        attributeUpdated(entityRow);
    } else if (entityName === "note_reordering") {
        noteReorderingUpdated(entityRow);
    }
}

eventService.subscribeBeccaLoader([eventService.ENTITY_DELETED, eventService.ENTITY_DELETE_SYNCED], ({ entityName, entityId }) => {
    if (!becca.loaded) {
        return;
    }

    if (entityName === "notes") {
        noteDeleted(entityId);
    } else if (entityName === "branches") {
        branchDeleted(entityId);
    } else if (entityName === "attributes") {
        attributeDeleted(entityId);
    } else if (entityName === "etapi_tokens") {
        etapiTokenDeleted(entityId);
    }
});

function noteDeleted(noteId: string) {
    delete becca.notes[noteId];

    becca.dirtyNoteSetCache();
}

function branchDeleted(branchId: string) {
    const branch = becca.branches[branchId];

    if (!branch) {
        return;
    }

    const childNote = becca.notes[branch.noteId];

    if (childNote) {
        childNote.parents = childNote.parents.filter((parent) => parent.noteId !== branch.parentNoteId);
        childNote.parentBranches = childNote.parentBranches.filter((parentBranch) => parentBranch.branchId !== branch.branchId);

        if (childNote.parents.length > 0) {
            // subtree notes might lose some inherited attributes
            childNote.invalidateSubTree();
        }
    }

    const parentNote = becca.notes[branch.parentNoteId];

    if (parentNote) {
        parentNote.children = parentNote.children.filter((child) => child.noteId !== branch.noteId);
    }

    delete becca.childParentToBranch[`${branch.noteId}-${branch.parentNoteId}`];
    if (branch.branchId) {
        delete becca.branches[branch.branchId];
    }
}

function noteUpdated(entityRow: NoteRow) {
    const note = becca.notes[entityRow.noteId];

    if (note) {
        // TODO, this wouldn't have worked in the original implementation since the variable was named __flatTextCache.
        // type / mime could have been changed, and they are present in flatTextCache
        note.__flatTextCache = null;
    }
}

function branchUpdated(branchRow: BranchRow) {
    const childNote = becca.notes[branchRow.noteId];

    if (childNote) {
        childNote.__flatTextCache = null;
        childNote.sortParents();

        // notes in the subtree can get new inherited attributes
        // this is in theory needed upon branch creation, but there's no "create" event for sync changes
        childNote.invalidateSubTree();
    }

    const parentNote = becca.notes[branchRow.parentNoteId];

    if (parentNote) {
        parentNote.sortChildren();
    }
}

function attributeDeleted(attributeId: string) {
    const attribute = becca.attributes[attributeId];

    if (!attribute) {
        return;
    }

    const note = becca.notes[attribute.noteId];

    if (note) {
        // first invalidate and only then remove the attribute (otherwise invalidation wouldn't be complete)
        if (attribute.isAffectingSubtree || note.isInherited()) {
            note.invalidateSubTree();
        } else {
            note.invalidateThisCache();
        }

        note.ownedAttributes = note.ownedAttributes.filter((attr) => attr.attributeId !== attribute.attributeId);

        const targetNote = attribute.targetNote;

        if (targetNote) {
            targetNote.targetRelations = targetNote.targetRelations.filter((rel) => rel.attributeId !== attribute.attributeId);
        }
    }

    delete becca.attributes[attribute.attributeId];

    const key = `${attribute.type}-${attribute.name.toLowerCase()}`;

    if (key in becca.attributeIndex) {
        becca.attributeIndex[key] = becca.attributeIndex[key].filter((attr) => attr.attributeId !== attribute.attributeId);
    }
}

function attributeUpdated(attributeRow: BAttribute) {
    const attribute = becca.attributes[attributeRow.attributeId];
    const note = becca.notes[attributeRow.noteId];

    if (note) {
        if (attribute.isAffectingSubtree || note.isInherited()) {
            note.invalidateSubTree();
        } else {
            note.invalidateThisCache();
        }
    }
}

function noteReorderingUpdated(branchIdList: number[]) {
    const parentNoteIds = new Set();

    for (const branchId in branchIdList) {
        const branch = becca.branches[branchId];

        if (branch) {
            branch.notePosition = branchIdList[branchId];

            parentNoteIds.add(branch.parentNoteId);
        }
    }
}

function etapiTokenDeleted(etapiTokenId: string) {
    delete becca.etapiTokens[etapiTokenId];
}


eventService.subscribeBeccaLoader(eventService.ENTER_PROTECTED_SESSION, () => {
    try {
        becca.decryptProtectedNotes();
    } catch (e: any) {
        getLog().error(`Could not decrypt protected notes: ${e.message} ${e.stack}`);
    }
});

eventService.subscribeBeccaLoader(eventService.LEAVE_PROTECTED_SESSION, load);

export { load, reload };

export default {
    load,
    reload,
    beccaLoaded
};