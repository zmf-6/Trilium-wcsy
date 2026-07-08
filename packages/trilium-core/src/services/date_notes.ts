import type BNote from "../becca/entities/bnote.js";

import attributeService from "./attributes.js";
import becca from "../becca/becca.js";
import cloningService from "./cloning.js";
import { dayjs, Dayjs, getFirstDayOfWeek1, getWeekInfo, WeekSettings } from "@triliumnext/commons";
import { getCurrentUserId } from "./user_context.js";
import { getLog } from "./log.js";
import hoistedNoteService from "./hoisted_note.js";
import noteService from "./notes.js";
import optionService from "./options.js";
import protectedSessionService from "./protected_session.js";
import searchContext from "./search/search_context.js";
import searchService from "./search/services/search.js";
import { getSql } from "./sql/index.js";
import { t } from "i18next";
import { ordinal } from "./i18n.js";
const CALENDAR_ROOT_LABEL = "calendarRoot";
const YEAR_LABEL = "yearNote";
const QUARTER_LABEL = "quarterNote";
const MONTH_LABEL = "monthNote";
const WEEK_LABEL = "weekNote";
const DATE_LABEL = "dateNote";

const WEEKDAY_TRANSLATION_IDS = [
    "weekdays.sunday", "weekdays.monday", "weekdays.tuesday",
    "weekdays.wednesday", "weekdays.thursday", "weekdays.friday",
    "weekdays.saturday", "weekdays.sunday"
];

const MONTH_TRANSLATION_IDS = [
    "months.january",
    "months.february",
    "months.march",
    "months.april",
    "months.may",
    "months.june",
    "months.july",
    "months.august",
    "months.september",
    "months.october",
    "months.november",
    "months.december"
];

type TimeUnit = "year" | "quarter" | "month" | "week" | "day";

const baseReplacements = {
    year: [ "year" ],
    quarter: [ "quarterNumber", "shortQuarter" ],
    month: [ "isoMonth", "monthNumber", "monthNumberPadded",
        "month", "shortMonth3", "shortMonth4" ],
    week: [ "weekNumber", "weekNumberPadded", "shortWeek", "shortWeek3" ],
    day: [ "isoDate", "dateNumber", "dateNumberPadded",
        "ordinal", "weekDay", "weekDay3", "weekDay2" ]
};

function getTimeUnitReplacements(timeUnit: TimeUnit): string[] {
    const units: TimeUnit[] = [ "year", "quarter", "month", "week", "day" ];
    const index = units.indexOf(timeUnit);
    return units.slice(0, index + 1).flatMap(unit => baseReplacements[unit]);
}

function getJournalNoteTitle(
    rootNote: BNote,
    timeUnit: TimeUnit,
    dateObj: Dayjs,
    number: number,
    weekYear?: number  // Optional: the week year for cross-year weeks
) {
    const patterns = {
        year: rootNote.getOwnedLabelValue("yearPattern") || "{year}",
        quarter: rootNote.getOwnedLabelValue("quarterPattern") || t("quarterNumber"),
        month: rootNote.getOwnedLabelValue("monthPattern") || "{monthNumberPadded} - {month}",
        week: rootNote.getOwnedLabelValue("weekPattern") || t("weekdayNumber"),
        day: rootNote.getOwnedLabelValue("datePattern") || "{dateNumberPadded} - {weekDay}"
    };

    const pattern = patterns[timeUnit];
    const monthName = t(MONTH_TRANSLATION_IDS[dateObj.month()]);
    const weekDay = t(WEEKDAY_TRANSLATION_IDS[dateObj.day()]);
    const numberStr = number.toString();
    const ordinalStr = ordinal(dateObj);

    // For week notes, use the weekYear if provided (handles cross-year weeks)
    const yearForDisplay = (timeUnit === "week" && weekYear !== undefined)
        ? weekYear.toString()
        : dateObj.format("YYYY");

    const allReplacements: Record<string, string> = {
        // Common date formats
        "{year}": yearForDisplay,

        // Month related
        "{isoMonth}": dateObj.format("YYYY-MM"),
        "{monthNumber}": numberStr,
        "{monthNumberPadded}": numberStr.padStart(2, "0"),
        "{month}": monthName,
        "{shortMonth3}": monthName.slice(0, 3),
        "{shortMonth4}": monthName.slice(0, 4),

        // Quarter related
        "{quarterNumber}": numberStr,
        "{shortQuarter}": `Q${numberStr}`,

        // Week related
        "{weekNumber}": numberStr,
        "{weekNumberPadded}": numberStr.padStart(2, "0"),
        "{shortWeek}": `W${numberStr}`,
        "{shortWeek3}": `W${numberStr.padStart(2, "0")}`,

        // Day related
        "{isoDate}": dateObj.format("YYYY-MM-DD"),
        "{dateNumber}": numberStr,
        "{dateNumberPadded}": numberStr.padStart(2, "0"),
        "{ordinal}": ordinalStr,
        "{weekDay}": weekDay,
        "{weekDay3}": weekDay.substring(0, 3),
        "{weekDay2}": weekDay.substring(0, 2)
    };

    const allowedReplacements = Object.entries(allReplacements).reduce((acc, [ key, value ]) => {
        const replacementKey = key.slice(1, -1);
        if (getTimeUnitReplacements(timeUnit).includes(replacementKey)) {
            acc[key] = value;
        }
        return acc;
    }, {} as Record<string, string>);

    return Object.entries(allowedReplacements).reduce(
        (title, [ key, value ]) => title.replace(new RegExp(key, "g"), value),
        pattern
    );
}

function createNote(parentNote: BNote, noteTitle: string) {
    return noteService.createNewNote({
        parentNoteId: parentNote.noteId,
        title: noteTitle,
        content: "",
        isProtected: parentNote.isProtected &&
         protectedSessionService.isProtectedSessionAvailable(),
        type: "text",
        userId: (parentNote as any).userId || null  // Inherit userId from parent
    }).note;
}

function getRootCalendarNote(): BNote {
    const currentUserId = getCurrentUserId();
    
    getLog().info(`[CALENDAR] ===== START: Looking for calendar for user=${currentUserId || 'anonymous'} =====`);

    // Method 1: Find by #calendarRoot label AND userId
    const allCalendars = attributeService.getNotesWithLabel("label", CALENDAR_ROOT_LABEL);
    getLog().info(`[CALENDAR] Method 1: Found ${allCalendars.length} notes with #calendarRoot label`);
    
    if (allCalendars.length > 0) {
        allCalendars.forEach((cal, idx) => {
            getLog().info(`[CALENDAR]   [${idx}] noteId=${cal.noteId}, title='${cal.title}', userId=${cal.userId}`);
        });

        if (currentUserId) {
            const userCalendar = allCalendars.find(cal => cal.userId === currentUserId);
            
            if (userCalendar) {
                getLog().info(`[CALENDAR] ✅ SUCCESS (Method 1): Found user's calendar (${userCalendar.noteId}, '${userCalendar.title}')`);
                return userCalendar;
            }
        } else if (allCalendars.length > 0) {
            getLog().info(`[CALENDAR] ✅ SUCCESS (Method 1): Using first available calendar (${allCalendars[0].noteId})`);
            return allCalendars[0];
        }
    }

    // Method 2: DIRECT TRAVERSAL of root's children - find Journal/Calendar by title + userId (MOST RELIABLE!)
    if (currentUserId) {
        getLog().info(`[CALENDAR] Method 2: Traversing root's children to find Journal/Calendar for user=${currentUserId}`);
        
        try {
            const rootNote = becca.notes["root"];
            getLog().info(`[CALENDAR] rootNote object: ${JSON.stringify({noteId: rootNote?.noteId, title: rootNote?.title, hasChildren: !!rootNote?.children})}`);
            
            if (rootNote && rootNote.children) {
                const childrenArray = Array.from(rootNote.children);  // Convert to array to ensure iteration
                getLog().info(`[CALENDAR] Root has ${childrenArray.length} children (converted to array)`);
                
                for (let idx = 0; idx < childrenArray.length; idx++) {
                    const childBranch = childrenArray[idx];
                    getLog().info(`[CALENDAR]   Processing child[${idx}]: branch=${JSON.stringify({branchId: childBranch?.branchId, noteId: childBranch?.noteId})}`);
                    
                    let childNote;
                    
                    // Try multiple ways to access the note
                    if (childBranch.note) {
                        childNote = childBranch.note;
                        getLog().info(`[CALENDAR]     ✓ Got note from childBranch.note`);
                    } else if (childBranch.noteId && becca.notes[childBranch.noteId]) {
                        childNote = becca.notes[childBranch.noteId];
                        getLog().info(`[CALENDAR]     ✓ Got note from becca.notes[${childBranch.noteId}]`);
                    } else {
                        getLog().error(`[CALENDAR]     ✗ Cannot access note for child[${idx}]!`);
                        continue;  // Skip this child
                    }
                    
                    const isJournalOrCalendar = 
                        childNote.title === "Journal" || 
                        childNote.title === "Calendar";
                    
                    const belongsToUser = childNote.userId === currentUserId;
                    
                    getLog().info(`[CALENDAR]   ✅ Child[${idx}]: noteId='${childNote.noteId}', title='${childNote.title}', userId='${childNote.userId}', isJournal=${isJournalOrCalendar}, isUser=${belongsToUser}`);
                    
                    if (isJournalOrCalendar && belongsToUser) {
                        getLog().info(`[CALENDAR] 🎉 SUCCESS (Method 2): Found user's ${childNote.title} (${childNote.noteId}) by direct traversal!`);
                        
                        // Auto-add #calendarRoot label for future fast lookups
                        try {
                            if (!childNote.hasLabel(CALENDAR_ROOT_LABEL)) {
                                attributeService.createLabel(childNote.noteId, CALENDAR_ROOT_LABEL);
                                getLog().info(`[CALENDAR] 🏷️ Auto-added #calendarRoot label to ${childNote.title}`);
                            } else {
                                getLog().info(`[CALENDAR] ${childNote.title} already has #calendarRoot label`);
                            }
                        } catch (labelErr) {
                            getLog().error(`[CALENDAR] Failed to add label: ${labelErr.message}`);
                        }
                        
                        return childNote;
                    }
                }
                
                getLog().info(`[CALENDAR] ❌ Method 2: Checked all ${childrenArray.length} children but no matching Journal/Calendar found for user=${currentUserId}`);
            } else {
                getLog().error(`[CALENDAR] Root note or children not accessible: rootNote=${!!rootNote}, children=${!!rootNote?.children}`);
            }
        } catch (e) {
            getLog().error(`[CALENDAR] 💥 Error in Method 2: ${e.message}\n${e.stack}`);
        }
    }

    // Method 3: Last resort - create new Journal only if absolutely nothing found
    getLog().info(`[CALENDAR] Method 3: No existing calendar found, MUST CREATE new Journal...`);
    
    let newJournal;
    getSql().transactional(() => {
        newJournal = noteService.createNewNote({
            parentNoteId: "root",
            title: "Journal",
            target: "into",
            isProtected: false,
            type: "text",
            content: "",
            userId: currentUserId
        }).note;

        attributeService.createLabel(newJournal.noteId, CALENDAR_ROOT_LABEL);
        attributeService.createLabel(newJournal.noteId, "sorted");
        
        getLog().info(`[CALENDAR] ⚠️ CREATED NEW: Journal for user=${currentUserId || 'public'}, noteId=${newJournal.noteId}`);
    });

    getLog().info(`[CALENDAR] ===== END: Returning journal=${newJournal.noteId} =====`);
    return newJournal;
}

function getYearNote(dateStr: string, _rootNote: BNote | null = null): BNote {
    const rootNote = _rootNote || getRootCalendarNote();

    const yearStr = dateStr.trim().substring(0, 4);

    let yearNote = searchService.findFirstNoteWithQuery(
        `#${YEAR_LABEL}="${yearStr}"`, new searchContext({ ancestorNoteId: rootNote.noteId })
    );

    if (yearNote) {
        return yearNote;
    }

    getSql().transactional(() => {
        yearNote = createNote(rootNote, yearStr);

        attributeService.createLabel(yearNote.noteId, YEAR_LABEL, yearStr);
        attributeService.createLabel(yearNote.noteId, "sorted");

        const yearTemplateAttr = rootNote.getOwnedAttribute("relation", "yearTemplate");

        if (yearTemplateAttr) {
            attributeService.createRelation(yearNote.noteId, "template", yearTemplateAttr.value);
        }
    });

    return yearNote as unknown as BNote;
}

function getQuarterNumberStr(date: Dayjs) {
    return `${date.year()}-Q${date.quarter()}`;
}

function getQuarterNote(quarterStr: string, _rootNote: BNote | null = null): BNote {
    const rootNote = _rootNote || getRootCalendarNote();

    quarterStr = quarterStr.trim().substring(0, 7);

    let quarterNote = searchService.findFirstNoteWithQuery(
        `#${QUARTER_LABEL}="${quarterStr}"`, new searchContext({ ancestorNoteId: rootNote.noteId })
    );

    if (quarterNote) {
        return quarterNote;
    }

    const [ yearStr, quarterNumberStr ] = quarterStr.trim().split("-Q");
    const quarterNumber = parseInt(quarterNumberStr);
    const firstMonth = (quarterNumber - 1) * 3;
    const quarterStartDate = dayjs().year(parseInt(yearStr)).month(firstMonth).date(1);

    const yearNote = getYearNote(yearStr, rootNote);
    const noteTitle = getJournalNoteTitle(
        rootNote, "quarter", quarterStartDate, quarterNumber
    );

    getSql().transactional(() => {
        quarterNote = createNote(yearNote, noteTitle);

        attributeService.createLabel(quarterNote.noteId, QUARTER_LABEL, quarterStr);
        attributeService.createLabel(quarterNote.noteId, "sorted");

        const quarterTemplateAttr = rootNote.getOwnedAttribute("relation", "quarterTemplate");

        if (quarterTemplateAttr) {
            attributeService.createRelation(
                quarterNote.noteId, "template", quarterTemplateAttr.value
            );
        }
    });

    return quarterNote as unknown as BNote;
}

function getMonthNote(dateStr: string, _rootNote: BNote | null = null): BNote {
    const rootNote = _rootNote || getRootCalendarNote();

    const monthStr = dateStr.substring(0, 7);
    const monthNumber = dateStr.substring(5, 7);

    let monthNote = searchService.findFirstNoteWithQuery(
        `#${MONTH_LABEL}="${monthStr}"`, new searchContext({ ancestorNoteId: rootNote.noteId })
    );

    if (monthNote) {
        return monthNote;
    }

    let monthParentNote: BNote | null;

    if (rootNote.hasLabel("enableQuarterNote")) {
        monthParentNote = getQuarterNote(getQuarterNumberStr(dayjs(dateStr)), rootNote);
    } else {
        monthParentNote = getYearNote(dateStr, rootNote);
    }

    const noteTitle = getJournalNoteTitle(
        rootNote, "month", dayjs(dateStr), parseInt(monthNumber)
    );

    getSql().transactional(() => {
        monthNote = createNote(monthParentNote, noteTitle);

        attributeService.createLabel(monthNote.noteId, MONTH_LABEL, monthStr);
        attributeService.createLabel(monthNote.noteId, "sorted");

        const monthTemplateAttr = rootNote.getOwnedAttribute("relation", "monthTemplate");

        if (monthTemplateAttr) {
            attributeService.createRelation(monthNote.noteId, "template", monthTemplateAttr.value);
        }
    });

    return monthNote as unknown as BNote;
}

function getWeekSettings(): WeekSettings {
    return {
        firstDayOfWeek: parseInt(optionService.getOptionOrNull("firstDayOfWeek") ?? "1", 10),
        firstWeekOfYear: parseInt(optionService.getOptionOrNull("firstWeekOfYear") ?? "0", 10),
        minDaysInFirstWeek: parseInt(optionService.getOptionOrNull("minDaysInFirstWeek") ?? "4", 10)
    };
}

function getWeekStartDate(date: Dayjs): Dayjs {
    const firstDayISO = parseInt(optionService.getOptionOrNull("firstDayOfWeek") ?? "1", 10);
    const day = date.isoWeekday();
    const diff = (day - firstDayISO + 7) % 7;
    return date.clone().subtract(diff, "day").startOf("day");
}

function getWeekNumberStr(date: Dayjs): string {
    const { weekYear, weekNumber } = getWeekInfo(date, getWeekSettings());
    return `${weekYear}-W${weekNumber.toString().padStart(2, "0")}`;
}

function getWeekFirstDayNote(dateStr: string, rootNote: BNote | null = null) {
    const weekStartDate = getWeekStartDate(dayjs(dateStr));
    return getDayNote(weekStartDate.format("YYYY-MM-DD"), rootNote);
}

/**
 * Returns the {@link BNote} corresponding to the given week. If there is no note associated yet to that week, it will be created and returned instead.
 *
 * @param weekStr the week for which to return the corresponding note, in the format `2024-W04`.
 * @param _rootNote a {@link BNote} representing the calendar root, or {@code null} or not specified to use the default root calendar note.
 * @returns a Promise that resolves to the {@link BNote} corresponding to the week note.
 */
function getWeekNote(weekStr: string, _rootNote: BNote | null = null): BNote | null {
    const rootNote = _rootNote || getRootCalendarNote();
    if (!rootNote.hasLabel("enableWeekNote")) {
        return null;
    }

    weekStr = weekStr.trim().substring(0, 8);

    let weekNote = searchService.findFirstNoteWithQuery(
        `#${WEEK_LABEL}="${weekStr}"`, new searchContext({ ancestorNoteId: rootNote.noteId })
    );

    if (weekNote) {
        return weekNote;
    }

    const [ yearStr, weekNumStr ] = weekStr.trim().split("-W");
    const weekNumber = parseInt(weekNumStr);
    const weekYear = parseInt(yearStr);

    // Calculate week start date based on user's first week of year settings.
    // This correctly handles cross-year weeks based on user preferences.
    const firstDayOfWeek1 = getFirstDayOfWeek1(weekYear, getWeekSettings());
    const startDate = firstDayOfWeek1.add(weekNumber - 1, "week");
    const endDate = startDate.add(6, "day");

    const startMonth = startDate.month();
    const endMonth = endDate.month();

    const monthNote = getMonthNote(startDate.format("YYYY-MM-DD"), rootNote);
    const noteTitle = getJournalNoteTitle(rootNote, "week", startDate, weekNumber, weekYear);

    getSql().transactional(() => {
        weekNote = createNote(monthNote, noteTitle);

        attributeService.createLabel(weekNote.noteId, WEEK_LABEL, weekStr);
        attributeService.createLabel(weekNote.noteId, "sorted");

        const weekTemplateAttr = rootNote.getOwnedAttribute("relation", "weekTemplate");

        if (weekTemplateAttr) {
            attributeService.createRelation(weekNote.noteId, "template", weekTemplateAttr.value);
        }

        // If the week spans different months, clone the week note in the other month as well
        if (startMonth !== endMonth) {
            const secondMonthNote = getMonthNote(endDate.format("YYYY-MM-DD"), rootNote);
            cloningService.cloneNoteToParentNote(weekNote.noteId, secondMonthNote.noteId);
        }
    });

    return weekNote as unknown as BNote;
}

function getDayNote(dateStr: string, _rootNote: BNote | null = null): BNote {
    const rootNote = _rootNote || getRootCalendarNote();

    dateStr = dateStr.trim().substring(0, 10);

    let dateNote = searchService.findFirstNoteWithQuery(
        `#${DATE_LABEL}="${dateStr}"`, new searchContext({ ancestorNoteId: rootNote.noteId })
    );

    if (dateNote) {
        return dateNote;
    }

    let dateParentNote: BNote | null;

    if (rootNote.hasLabel("enableWeekNote")) {
        dateParentNote = getWeekNote(getWeekNumberStr(dayjs(dateStr)), rootNote);
    } else {
        dateParentNote = getMonthNote(dateStr, rootNote);
    }

    const dayNumber = dateStr.substring(8, 10);
    const noteTitle = getJournalNoteTitle(
        rootNote, "day", dayjs(dateStr), parseInt(dayNumber)
    );

    getSql().transactional(() => {
        dateNote = createNote(dateParentNote as BNote, noteTitle);

        attributeService.createLabel(dateNote.noteId, DATE_LABEL, dateStr.substring(0, 10));

        const dateTemplateAttr = rootNote.getOwnedAttribute("relation", "dateTemplate");

        if (dateTemplateAttr) {
            attributeService.createRelation(dateNote.noteId, "template", dateTemplateAttr.value);
        }
    });

    return dateNote as unknown as BNote;
}

function getTodayNote(rootNote: BNote | null = null) {
    return getDayNote(dayjs().format("YYYY-MM-DD"), rootNote);
}

export default {
    getRootCalendarNote,
    getYearNote,
    getQuarterNote,
    getMonthNote,
    getWeekNote,
    getWeekFirstDayNote,
    getDayNote,
    getTodayNote,
    getJournalNoteTitle
};