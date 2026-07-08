import BAttribute from "../../becca/entities/battribute";
import BNote from "../../becca/entities/bnote";
import becca from "../../becca/becca";
import type { BacklinkCountResponse, BacklinksResponse } from "@triliumnext/commons";
import type { Request } from "express";
import { HTMLElement, parse, TextNode } from "node-html-parser";
import { getCurrentUserId } from "../../services/user_context.js";

// System note IDs visible to all users in note map
const SYSTEM_NOTE_IDS = new Set([
    "root", "_hidden", "_search", "_globalNoteMap", "_sqlConsole",
    "_llmChat", "_share", "_bulkAction", "_taskStates",
    "_taskStateNone", "_taskStateDoing", "_taskStateDone",
    "_taskStateMaybe", "_taskStateCancelled",
    "_lbRoot", "_lbAvailableLaunchers", "_lbVisibleLaunchers",
    "_options", "_help", "_etapiTokens", "_mobileRoot"
]);

function isSystemNoteOrResource(noteId: string): boolean {
    return SYSTEM_NOTE_IDS.has(noteId) || noteId.startsWith("_help_") || noteId.startsWith("_template_");
}

function isNoteVisibleForUser(note: BNote, userId: string | null): boolean {
    if (!userId) return true; // Single user mode - show all
    
    const noteUserId = (note as any).userId;
    
    // Allow if:
    // 1. Note belongs to current user
    if (noteUserId === userId) return true;
    
    // 2. Note is a system resource (visible to all)
    if (isSystemNoteOrResource(note.noteId)) return true;
    
    // Block everything else (other users' notes, legacy public notes)
    return false;
}

interface TreeLink {
    sourceNoteId: string;
    targetNoteId: string;
}

function buildDescendantCountMap(noteIdsToCount: string[]) {
    /* v8 ignore next 3 -- defensive guard: callers always pass a real array (noteIdsArray / Array.from(noteIds)) */
    if (!Array.isArray(noteIdsToCount)) {
        throw new Error("noteIdsToCount: type error");
    }

    const noteIdToCountMap: Record<string, number> = Object.create(null);

    function getCount(noteId: string): number {
        if (!(noteId in noteIdToCountMap)) {
            const note = becca.getNote(noteId);
            /* v8 ignore next 3 -- defensive guard: noteIds come from real notes / their resolved children */
            if (!note) {
                return 0;
            }

            const hiddenImageNoteIds = note.getRelations("imageLink").map((rel) => rel.value);
            const childNoteIds = note.children.map((child) => child.noteId);
            const nonHiddenNoteIds = childNoteIds.filter((childNoteId) => !hiddenImageNoteIds.includes(childNoteId));

            noteIdToCountMap[noteId] = nonHiddenNoteIds.length;

            for (const child of note.children) {
                noteIdToCountMap[noteId] += getCount(child.noteId);
            }
        }

        return noteIdToCountMap[noteId];
    }
    noteIdsToCount.forEach((noteId) => {
        getCount(noteId);
    });

    return noteIdToCountMap;
}
function getNeighbors(note: BNote, depth: number): string[] {
    if (depth === 0) {
        return [];
    }

    const retNoteIds: string[] = [];

    function isIgnoredRelation(relation: BAttribute) {
        return ["relationMapLink", "template", "inherit", "image", "ancestor"].includes(relation.name);
    }

    // forward links
    for (const relation of note.getRelations()) {
        if (isIgnoredRelation(relation)) {
            continue;
        }

        const targetNote = relation.getTargetNote();

        if (!targetNote || targetNote.isLabelTruthy("excludeFromNoteMap")) {
            continue;
        }

        retNoteIds.push(targetNote.noteId);

        for (const noteId of getNeighbors(targetNote, depth - 1)) {
            retNoteIds.push(noteId);
        }
    }

    // backward links
    for (const relation of note.getTargetRelations()) {
        if (isIgnoredRelation(relation)) {
            continue;
        }

        const sourceNote = relation.getNote();

        if (!sourceNote || sourceNote.isLabelTruthy("excludeFromNoteMap")) {
            continue;
        }

        retNoteIds.push(sourceNote.noteId);

        for (const noteId of getNeighbors(sourceNote, depth - 1)) {
            retNoteIds.push(noteId);
        }
    }

    return retNoteIds;
}

function getLinkMap(req: Request<{ noteId: string }>) {
    const mapRootNote = becca.getNoteOrThrow(req.params.noteId);
    const userId = getCurrentUserId();

    // if the map root itself has "excludeFromNoteMap" attribute (journal typically) then there wouldn't be anything
    // to display, so we'll just ignore it
    const ignoreExcludeFromNoteMap = mapRootNote.isLabelTruthy("excludeFromNoteMap");
    let unfilteredNotes;

    const toSet = (data: unknown) => new Set<string>(data instanceof Array ? data : []);

    const excludeRelations = toSet(req.body.excludeRelations);
    const includeRelations = toSet(req.body.includeRelations);

    if (mapRootNote.type === "search") {
        // for search notes, we want to consider the direct search results only without the descendants
        unfilteredNotes = mapRootNote.getSearchResultNotes();
    } else {
        unfilteredNotes = mapRootNote.getSubtree({
            includeArchived: false,
            resolveSearch: true,
            includeHidden: mapRootNote.isInHiddenSubtree()
        }).notes;
    }

    // Apply user isolation filter in multi-user mode
    let filteredNotes = unfilteredNotes;
    if (userId) {
        filteredNotes = unfilteredNotes.filter((note) => isNoteVisibleForUser(note, userId));
    }

    const noteIds = new Set<string>(filteredNotes.filter((note) => ignoreExcludeFromNoteMap || !note.isLabelTruthy("excludeFromNoteMap")).map((note) => note.noteId));

    if (mapRootNote.type === "search") {
        noteIds.delete(mapRootNote.noteId);
    }

    // Only add neighbors that belong to current user in multi-user mode
    if (!userId) {
        for (const noteId of getNeighbors(mapRootNote, 3)) {
            noteIds.add(noteId);
        }
    } else {
        // In multi-user mode, only add neighbor notes that belong to current user or are system resources
        const allNeighborIds = getNeighbors(mapRootNote, 3);
        for (const neighborId of allNeighborIds) {
            const neighborNote = becca.getNote(neighborId);
            if (neighborNote && isNoteVisibleForUser(neighborNote, userId)) {
                noteIds.add(neighborId);
            }
        }
    }

    const noteIdsArray = Array.from(noteIds);

    const notes = noteIdsArray.map((noteId) => {
        const note = becca.getNoteOrThrow(noteId);

        return [note.noteId, note.getTitleOrProtected(), note.type, note.getLabelValue("color")];
    });

    const links = Object.values(becca.attributes)
        .filter((rel) => {
            if (rel.type !== "relation" || rel.name === "relationMapLink" || rel.name === "template" || rel.name === "inherit") {
                return false;
            } else if (!noteIds.has(rel.noteId) || !noteIds.has(rel.value)) {
                return false;
            } else if (rel.name === "imageLink") {
                const parentNote = becca.getNote(rel.noteId);
                /* v8 ignore next 3 -- defensive guard: rel.noteId is already constrained to noteIds (existing notes) */
                if (!parentNote) {
                    return false;
                }

                return !parentNote.getChildNotes().find((childNote) => childNote.noteId === rel.value);
            } else if (includeRelations.size != 0 && !includeRelations.has(rel.name)) {
                return false;
            } else if (excludeRelations.has(rel.name)) {
                return false;
            }
            return true;

        })
        .map((rel) => ({
            id: `${rel.noteId}-${rel.name}-${rel.value}`,
            sourceNoteId: rel.noteId,
            targetNoteId: rel.value,
            name: rel.name
        }));

    return {
        notes,
        noteIdToDescendantCountMap: buildDescendantCountMap(noteIdsArray),
        links
    };
}

function getTreeMap(req: Request<{ noteId: string }>) {
    const mapRootNote = becca.getNoteOrThrow(req.params.noteId);
    const userId = getCurrentUserId();
    
    // if the map root itself has "excludeFromNoteMap" (journal typically) then there wouldn't be anything to display,
    // so we'll just ignore it
    const ignoreExcludeFromNoteMap = mapRootNote.isLabelTruthy("excludeFromNoteMap");
    const subtree = mapRootNote.getSubtree({
        includeArchived: false,
        resolveSearch: true,
        includeHidden: mapRootNote.isInHiddenSubtree()
    });

    // Apply user isolation filter in multi-user mode
    let filteredSubtreeNotes = subtree.notes;
    if (userId) {
        filteredSubtreeNotes = subtree.notes.filter((note) => isNoteVisibleForUser(note, userId));
    }

    const notes = filteredSubtreeNotes
        .filter((note) => ignoreExcludeFromNoteMap || !note.isLabelTruthy("excludeFromNoteMap"))
        .filter((note) => {
            if (note.type !== "image" || note.getChildNotes().length > 0) {
                return true;
            }

            const imageLinkRelation = note.getTargetRelations().find((rel) => rel.name === "imageLink");

            if (!imageLinkRelation) {
                return true;
            }

            return !note.getParentNotes().find((parentNote) => parentNote.noteId === imageLinkRelation.noteId);
        })
        .map((note) => [note.noteId, note.getTitleOrProtected(), note.type, note.getLabelValue("color")]);

    const noteIds = new Set<string>();
    notes.forEach(([noteId]) => noteId && noteIds.add(noteId));

    // Filter relationships to only include those between visible notes in multi-user mode
    const links: TreeLink[] = [];

    for (const { parentNoteId, childNoteId } of subtree.relationships) {
        if (!noteIds.has(parentNoteId) || !noteIds.has(childNoteId)) {
            continue;
        }
        
        // Additional check: ensure both parent and child are visible to current user
        if (userId) {
            const parentNote = becca.getNote(parentNoteId);
            const childNote = becca.getNote(childNoteId);
            
            if (!parentNote || !childNote) continue;
            if (!isNoteVisibleForUser(parentNote, userId) || !isNoteVisibleForUser(childNote, userId)) {
                continue; // Skip relationships involving other users' notes
            }
        }

        links.push({
            sourceNoteId: parentNoteId,
            targetNoteId: childNoteId
        });
    }

    const noteIdToDescendantCountMap = buildDescendantCountMap(Array.from(noteIds));

    updateDescendantCountMapForSearch(noteIdToDescendantCountMap, subtree.relationships);

    return {
        notes,
        noteIdToDescendantCountMap,
        links
    };
}

function updateDescendantCountMapForSearch(noteIdToDescendantCountMap: Record<string, number>, relationships: { parentNoteId: string; childNoteId: string }[]) {
    for (const { parentNoteId, childNoteId } of relationships) {
        const parentNote = becca.notes[parentNoteId];
        if (!parentNote || parentNote.type !== "search") {
            continue;
        }

        noteIdToDescendantCountMap[parentNote.noteId] = noteIdToDescendantCountMap[parentNoteId] || 0;
        noteIdToDescendantCountMap[parentNote.noteId] += noteIdToDescendantCountMap[childNoteId] || 1;
    }
}

function removeImages(document: HTMLElement) {
    const images = document.getElementsByTagName("img");
    for (const image of images) {
        image.remove();
    }
}

const EXCERPT_CHAR_LIMIT = 200;
type ElementOrText = HTMLElement | TextNode;

export function findExcerpts(sourceNote: BNote, referencedNoteId: string) {
    const html = sourceNote.getContent();
    const document = parse(html.toString());

    const excerpts: string[] = [];

    removeImages(document);

    for (const linkEl of document.querySelectorAll("a")) {
        const href = linkEl.getAttribute("href");

        if (!href || !href.endsWith(referencedNoteId)) {
            continue;
        }

        linkEl.classList.add("backlink-link");

        let centerEl: HTMLElement = linkEl;

        while (centerEl.tagName !== "BODY" && centerEl.parentNode && (centerEl.parentNode?.textContent?.length || 0) <= EXCERPT_CHAR_LIMIT) {
            centerEl = centerEl.parentNode;
        }

        const excerptEls: ElementOrText[] = [centerEl];
        let excerptLength = centerEl.textContent?.length || 0;
        let left: ElementOrText = centerEl;
        let right: ElementOrText = centerEl;

        while (excerptLength < EXCERPT_CHAR_LIMIT) {
            let added = false;

            const prev: HTMLElement | null = left.previousElementSibling;

            if (prev) {
                const prevText = prev.textContent || "";

                if (prevText.length + excerptLength > EXCERPT_CHAR_LIMIT) {
                    const prefix = prevText.substr(prevText.length - (EXCERPT_CHAR_LIMIT - excerptLength));

                    const textNode = new TextNode(`…${prefix}`);
                    excerptEls.unshift(textNode);

                    break;
                }

                left = prev;
                excerptEls.unshift(left);
                excerptLength += prevText.length;
                added = true;
            }

            const next: HTMLElement | null = right.nextElementSibling;

            if (next) {
                const nextText = next.textContent;

                if (nextText && nextText.length + excerptLength > EXCERPT_CHAR_LIMIT) {
                    const suffix = nextText.substr(nextText.length - (EXCERPT_CHAR_LIMIT - excerptLength));

                    const textNode = new TextNode(`${suffix}…`);
                    excerptEls.push(textNode);

                    break;
                }

                right = next;
                excerptEls.push(right);
                excerptLength += nextText?.length || 0;
                added = true;
            }

            if (!added) {
                break;
            }
        }

        const excerptWrapper = new HTMLElement("div", {});
        excerptWrapper.classList.add("ck-content");
        excerptWrapper.classList.add("backlink-excerpt");

        for (const childEl of excerptEls) {
            excerptWrapper.appendChild(childEl);
        }

        excerpts.push(excerptWrapper.outerHTML);
    }
    return excerpts;
}

function getFilteredBacklinks(note: BNote, userId: string | null): BAttribute[] {
    let backlinks = note
        .getTargetRelations()
        // search notes have "ancestor" relations which are not interesting
        .filter((relation) => !!relation.getNote() && relation.getNote().type !== "search");
    
    // Apply user isolation filter in multi-user mode
    if (userId) {
        backlinks = backlinks.filter((backlink) => {
            const sourceNote = backlink.getNote();
            if (!sourceNote) return false;
            return isNoteVisibleForUser(sourceNote, userId);
        });
    }
    
    return backlinks;
}

function getBacklinks(req: Request<{ noteId: string }>): BacklinksResponse {
    const { noteId } = req.params;
    const note = becca.getNoteOrThrow(noteId);
    const userId = getCurrentUserId();

    let backlinksWithExcerptCount = 0;

    return getFilteredBacklinks(note, userId).map((backlink) => {
        const sourceNote = backlink.note;

        if (sourceNote.type !== "text" || backlinksWithExcerptCount > 50) {
            return {
                noteId: sourceNote.noteId,
                relationName: backlink.name
            } satisfies BacklinksResponse[number];
        }

        backlinksWithExcerptCount++;

        const excerpts = findExcerpts(sourceNote, noteId);
        return {
            noteId: sourceNote.noteId,
            excerpts
        } satisfies BacklinksResponse[number];
    });
}

function getBacklinkCount(req: Request<{ noteId: string }>): BacklinkCountResponse {
    const { noteId } = req.params;

    const note = becca.getNoteOrThrow(noteId);
    const userId = getCurrentUserId();

    return {
        count: getFilteredBacklinks(note, userId).length
    } satisfies BacklinkCountResponse;
}

export default {
    getLinkMap,
    getTreeMap,
    getBacklinks,
    getBacklinkCount
};