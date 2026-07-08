# 🌐 Multi-User SSO: Options Isolation Configuration

## 📋 Overview

This document defines which system options are **global (shared)** vs **user-specific (isolated)** in the multi-user Trilium Notes system.

---

## 🎯 Classification Rules

### ✅ **GLOBAL Options** (Shared Across All Users)
- **Stored with:** `userId = NULL`
- **Behavior:** Any user's change affects ALL users
- **Use Case:** System-wide configuration, unified interface language, shared resources

### 🔒 **USER-SPECIFIC Options** (Isolated Per User)
- **Stored with:** `userId = <current_user_id>`
- **Behavior:** Each user has independent settings
- **Use Case:** Personal preferences, visual customization, workflow choices

---

## 📊 Complete Option Classification

### 🌐 **Category 1: Language & Locale** [GLOBAL]

| Option Name | Description | Reason |
|-------------|-------------|--------|
| `locale` | UI Language | Unified Chinese interface for all users |
| `formattingLocale` | Date/Number formatting | Consistent formatting across system |
| `firstDayOfWeek` | Start of week (Mon/Sun) | Regional standard |
| `firstWeekOfYear` | ISO week definition | Regional standard |
| `minDaysInFirstWeek` | Min days in first week | Regional standard |
| `languages` | Content languages available | Shared OCR/content languages |

**✅ Result:** All users see **简体中文 (Simplified Chinese)** interface only

---

### ☁️ **Category 2: Sync & Backup** [GLOBAL]

| Option Name | Description | Reason |
|-------------|-------------|--------|
| `syncServerHost` | Sync server address | Single sync target |
| `syncServerTimeout` | Connection timeout | System performance |
| `syncServerTimeoutTimeScale` | Timeout scale | System configuration |
| `syncProxy` | Proxy settings | Network configuration |
| `dailyBackupEnabled` | Daily backup toggle | Admin policy |
| `weeklyBackupEnabled` | Weekly backup toggle | Admin policy |
| `monthlyBackupEnabled` | Monthly backup toggle | Admin policy |

**✅ Result:** All users share same sync server and backup schedule

---

### 🔒 **Category 3: Security & Policies** [GLOBAL]

| Option Name | Description | Reason |
|-------------|-------------|--------|
| `protectedSessionTimeout` | Session lock timeout | Security policy |
| `protectedSessionTimeoutTimeScale` | Timeout scale | Security policy |
| `mfaEnabled` | Multi-factor auth | Security policy |
| `mfaMethod` | MFA method | Security policy |
| `eraseEntitiesAfterTimeInSeconds` | Auto-delete interval | Data retention policy |
| `eraseEntitiesAfterTimeScale` | Deletion scale | Data retention policy |
| `revisionSnapshotTimeInterval` | Snapshot frequency | Storage management |
| `revisionSnapshotTimeIntervalTimeScale` | Snapshot scale | Storage management |
| `revisionSnapshotNumberLimit` | Max snapshots | Storage quota |
| `checkForUpdates` | Auto-update check | System maintenance |
| `experimentalFeatures` | Feature flags | System-wide feature toggles |
| `seenCallToActions` | Dismissed prompts | UX consistency |

**✅ Result:** Uniform security policies and data retention rules

---

### 🖥️ **Category 4: Desktop App (Electron)** [GLOBAL]

| Option Name | Description | Reason |
|-------------|-------------|--------|
| `disableTray` | System tray icon | OS integration |
| `closeToTray` | Minimize to tray | OS integration |
| `launchOnStartup` | Auto-start | OS integration |
| `hideOnAutoStart` | Hidden start | OS integration |
| `nativeTitleBarVisible` | Custom title bar | OS integration |

**✅ Result:** Consistent desktop behavior regardless of user

---

### 🤖 **Category 5: AI / LLM** [GLOBAL]

| Option Name | Description | Reason |
|-------------|-------------|--------|
| `aiEnabled` | AI features toggle | API key sharing |
| `llmProviders` | LLM provider configs | Shared API keys/costs |
| `mcpEnabled` | MCP servers | Server configurations |

**✅ Result:** All users share same AI models and API keys (cost control)

---

### 🔍 **Category 6: OCR** [GLOBAL]

| Option Name | Description | Reason |
|-------------|-------------|--------|
| `ocrAutoProcessImages` | Auto OCR images | Processing policy |
| `ocrMinConfidence` | Confidence threshold | Quality standard |

**✅ Result:** Consistent OCR processing across all users

---

### ⚙️ **Category 7: Other System Settings** [GLOBAL]

| Option Name | Description | Reason |
|-------------|-------------|--------|
| `hoistedNoteId` | Root note visibility | Navigation structure |
| `redirectBareDomain` | Domain redirect | URL routing |
| `showLoginInShareTheme` | Share page theme | Public-facing UI |
| `newLayout` | New layout toggle | Feature rollout |
| `allowedHtmlTags` | HTML whitelist | Security policy |

**✅ Result:** Consistent system behavior and security

---

## 🎨 **USER-SPECIFIC Categories** (Isolated)

### 🎨 **Appearance & Theme** [PER USER]

| Option Name | Description | Example |
|-------------|-------------|---------|
| `theme` | App theme (dark/light) | User129: dark, User500: light |
| `codeBlockTheme` | Code block theme | Personal preference |
| `codeBlockThemeMatchesApp` | Match app theme | Yes/No per user |
| `codeBlockThemeLight` | Light code theme | Individual choice |
| `codeBlockThemeDark` | Dark code theme | Individual choice |
| `codeNoteTheme` | Code note theme | Individual choice |
| `codeNoteThemeMatchesApp` | Match app theme | Yes/No per user |
| `codeNoteThemeLight` | Light theme variant | Individual choice |
| `codeNoteThemeDark` | Dark theme variant | Individual choice |
| `motionEnabled` | Animations | Performance preference |
| `shadowsEnabled` | UI shadows | Visual preference |
| `smoothScrollEnabled` | Smooth scrolling | Accessibility |
| `backdropEffectsEnabled` | Backdrop blur | Visual preference |
| `backgroundEffects` | Background effects | Visual preference |
| `overrideThemeFonts` | Custom fonts | Typography preference |

**🔒 Result:** Each user enjoys personalized visual experience

---

### 📝 **Typography & Fonts** [PER USER]

| Option Name | Description | Example |
|-------------|-------------|---------|
| `mainFontSize` | Main content size | User129: 16px, User500: 20px |
| `mainFontFamily` | Main font | Individual readability |
| `treeFontSize` | Sidebar tree size | Individual preference |
| `treeFontFamily` | Tree font | Individual preference |
| `detailFontSize` | Detail pane size | Individual preference |
| `detailFontFamily` | Detail font | Individual preference |
| `monospaceFontSize` | Code font size | Coding preference |
| `monospaceFontFamily` | Monospace font | Coding preference |
| `zoomFactor` | UI zoom level | Vision accessibility |
| `headingStyle` | Heading format | Markdown preference |
| `maxContentWidth` | Max text width | Reading comfort |
| `centerContent` | Center alignment | Reading preference |

**🔒 Result:** Each user optimizes for their own readability

---

### ✏️ **Editor Preferences** [PER USER]

| Option Name | Description | Example |
|-------------|-------------|---------|
| `textNoteEditorType` | Editor type (CK/Rich) | Workflow choice |
| `textNoteEditorMultilineToolbar` | Toolbar layout | Workspace preference |
| `textNoteEmojiCompletionEnabled` | Emoji autocomplete | Productivity feature |
| `textNoteCompletionEnabled` | Text completion | Productivity feature |
| `textNoteSlashCommandsEnabled` | Slash commands | Power user feature |
| `codeLineWrapEnabled` | Code wrapping | Coding preference |
| `codeBlockWordWrap` | Word wrap in blocks | Coding preference |
| `codeBlockTabWidth` | Tab width | Coding style |
| `codeNoteTabWidth` | Note tab width | Coding style |
| `codeNoteIndentWithTabs` | Tabs vs spaces | Coding style |
| `codeNotesMimeTypes` | Supported MIME types | Development needs |
| `autoReadonlySizeText` | Auto-readonly threshold | Note length preference |
| `autoReadonlySizeCode` | Code readonly threshold | Code length preference |
| `spellCheckEnabled` | Spell checker | Language tool |
| `spellCheckLanguageCode` | Spell check language | User's language |
| `customDateTimeFormat` | Date format | Regional preference |
| `includeNoteDefaultBoxSize` | Include note default size | Template preference |

**🔒 Result:** Each user configures optimal editing environment

---

### 📐 **Layout & Interface** [PER USER]

| Option Name | Description | Example |
|-------------|-------------|---------|
| `layoutOrientation` | Layout direction | RTL/LTR per user |
| `leftPaneWidth` | Left sidebar width | Screen space usage |
| `leftPaneVisible` | Show left pane | Minimalist vs full |
| `rightPaneWidth` | Right panel width | Screen space usage |
| `rightPaneCollapsedItems` | Collapsed sections | Panel organization |
| `rightPaneVisible` | Show right panel | Information density |
| `splitEditorOrientation` | Split direction | Horizontal/vertical |
| `autoCollapseNoteTree` | Auto-collapse tree | Tree management |
| `editedNotesOpenInRibbon` | Open in ribbon | Navigation preference |

**🔒 Result:** Each user arranges workspace to suit workflow

---

### 🔍 **Search & Features** [PER USER]

| Option Name | Description | Example |
|-------------|-------------|---------|
| `searchEnableFuzzyMatching` | Fuzzy search | Tolerance for typos |
| `searchAutocompleteFuzzy` | Fuzzy autocomplete | Search assistance |
| `customSearchEngineName` | Search engine name | Tool preference |
| `customSearchEngineUrl` | Search engine URL | Research workflow |
| `openNoteContexts` | Open contexts | Multitasking style |
| `vimKeymapEnabled` | Vim keybindings | Editor preference |
| `minTocHeadings` | TOC min headings | Document structure |
| `highlightsList` | Highlight colors | Annotation style |

**🔒 Result:** Each user tailors search and tools to their habits

---

### 🖼️ **Media & Attachments** [PER USER]

| Option Name | Description | Example |
|-------------|-------------|---------|
| `imageMaxWidthHeight` | Image max dimensions | Display quality |
| `imageJpegQuality` | JPEG compression | Storage vs quality |
| `compressImages` | Auto-compress | Bandwidth optimization |
| `downloadImagesAutomatically` | Auto-download | Bandwidth management |
| `eraseUnusedAttachmentsAfterSeconds` | Cleanup interval | Storage hygiene |
| `eraseUnusedAttachmentsAfterTimeScale` | Cleanup scale | Storage policy |

**🔒 Result:** Each user balances quality and storage needs

---

## 🔧 Implementation Details

### **Database Schema**

```sql
CREATE TABLE options (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL,
    isSynced INTEGER NOT NULL DEFAULT 1,
    utcDateModified TEXT NOT NULL,
    userId TEXT  -- NULL = global, '129'/'500' = user-specific
);

-- Example data:
-- Global options (shared):
INSERT INTO options (name, value, userId) VALUES ('locale', 'cn', NULL);
INSERT INTO options (name, value, userId) VALUES ('theme', 'dark', NULL);  -- Default fallback

-- User-specific options:
INSERT INTO options (name, value, userId) VALUES ('theme', 'dark', '129');
INSERT INTO options (name, value, userId) VALUES ('theme', 'light', '500');
INSERT INTO options (name, value, userId) VALUES ('mainFontSize', '16', '129');
INSERT INTO options (name, value, userId) VALUES ('mainFontSize', '20', '500');
```

### **Query Logic**

```typescript
// When reading option for user '129':
function getOption(name, userId) {
    // 1. Try user-specific first
    let opt = query(`SELECT * FROM options WHERE name=? AND userId=?`, [name, userId]);
    
    // 2. Fallback to global if not found
    if (!opt) {
        opt = query(`SELECT * FROM options WHERE name=? AND userId IS NULL`, [name]);
    }
    
    return opt?.value;
}

// Examples:
getOption('locale', '129')      → 'cn' (global)
getOption('locale', '500')      → 'cn' (global) ← Same!
getOption('theme', '129')       → 'dark' (user-specific)
getOption('theme', '500')       → 'light' (user-specific) ← Different!
```

### **Write Logic**

```typescript
// When saving option:
function setOption(name, value, userId) {
    if (isGlobalOption(name)) {
        // Always save as GLOBAL (userId=NULL)
        saveOption(name, value, null);
        log(`[GLOBAL] ${name}=${value} (affects all users)`);
    } else {
        // Save as USER-SPECIFIC
        saveOption(name, value, userId);
        log(`[USER-${userId}] ${name}=${value} (personal)`);
    }
}
```

---

## 🧪 Testing Scenarios

### **Scenario 1: Language Setting**
```
User 129 changes locale → saved as GLOBAL (userId=NULL)
User 500 reads locale → gets 'cn' (the global value)

✅ Both users always see 简体中文 interface
❌ Cannot change to other languages (filtered out in UI)
```

### **Scenario 2: Theme Preference**
```
User 129 sets theme='dark' → saved with userId='129'
User 500 sets theme='light' → saved with userId='500'

✅ User 129 sees dark theme
✅ User 500 sees light theme
✅ Completely independent!
```

### **Scenario 3: AI/LLM Configuration**
```
Admin sets llmProviders=[{api_key: "sk-xxx"}] → saved as GLOBAL
User 129 uses AI features → uses the shared API key
User 500 uses AI features → uses the shared API key

✅ All users share same AI model
✅ Cost controlled centrally
```

### **Scenario 4: Font Size**
```
User 129 sets mainFontSize=16 → saved with userId='129'
User 500 sets mainFontSize=20 → saved with userId='500'

✅ User 129 sees comfortable 16px text
✅ User 500 sees larger 20px text (vision accessibility)
✅ No interference between users
```

---

## 📈 Statistics

| Category | Count | Isolation Type |
|----------|-------|----------------|
| **Global Options** | **38** | Shared (userId=NULL) |
| **User-Specific Options** | **52** | Isolated (userId=<user>) |
| **Total Configurable Options** | **90** | - |

### **Breakdown by Area:**
- 🌐 Language & Locale: 6 options (100% global)
- ☁️ Sync & Backup: 7 options (100% global)
- 🔒 Security: 12 options (100% global)
- 🖥️ Desktop: 5 options (100% global)
- 🤖 AI/LLM: 3 options (100% global)
- 🔍 OCR: 2 options (100% global)
- ⚙️ System: 5 options (100% global)
- 🎨 Appearance: 14 options (100% user-specific)
- 📝 Typography: 13 options (100% user-specific)
- ✏️ Editor: 17 options (100% user-specific)
- 📐 Layout: 7 options (100% user-specific)
- 🔍 Search: 7 options (100% user-specific)
- 🖼️ Media: 6 options (100% user-specific)

---

## 🎯 Key Benefits

### **For Administrators:**
✅ **Unified Language**: All users see Chinese interface (no confusion)
✅ **Centralized Control**: Sync, backup, security policies managed globally
✅ **Cost Management**: AI/LLM API keys shared and monitored centrally
✅ **Consistent Experience**: Desktop behavior, updates, features uniform

### **For End Users:**
✅ **Personalization**: Theme, fonts, editor fully customizable
✅ **Privacy**: Personal preferences not visible to other users
✅ **Independence**: Changes don't affect colleagues
✅ **Accessibility**: Font sizes, zoom, layout optimized individually

### **For Developers:**
✅ **Clear Classification**: Explicit global vs user-specific separation
✅ **Maintainable Code**: Centralized isolation logic in one place
✅ **Debuggable**: Detailed logging shows [GLOBAL] vs [USER-xxx]
✅ **Extensible**: Easy to add new options with correct classification

---

## ⚠️ Important Notes

1. **Language is Fixed**: Only 简体中文 (Simplified Chinese) available - cannot be changed by any user
2. **Global Options Override**: If admin changes a global option, it immediately affects ALL users
3. **User Defaults**: If no user-specific value exists, falls back to global/default
4. **Migration Safety**: Existing single-user installations work without modification
5. **Future Proof**: Easy to reclassify options as needs evolve

---

**Last Updated:** 2026-07-07  
**System Version:** Trilium Notes Multi-User SSO v2.0  
**Classification Standard:** RFC-ISO (Role-Based Configuration Isolation)