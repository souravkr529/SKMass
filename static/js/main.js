// State management
let state = {
    accounts: [],
    uploadedFilename: "",
    sheetDisplayName: "", // Track a premium user-friendly display name
    columns: [],
    totalRows: 0,
    sentCount: 0,       // How many leads in the loaded sheet have already been emailed
    excludeEmailed: true, // Toggle: exclude already-sent leads during campaign
    activeTab: "accounts",
    pollInterval: null,
    redirectTimeout: null,
    lastLogCount: 0,
    sheetType: "",
    isHistorical: false, // Tracks if loaded from historical select dropdown
    sentEmails: [],
    sheetEmails: []
};

// DOM Elements
const navButtons = document.querySelectorAll(".nav-btn");
const tabPanels = document.querySelectorAll(".tab-panel");
const tabTitle = document.getElementById("tab-title");
const tabSubtitle = document.getElementById("tab-subtitle");
const globalStatusIndicator = document.getElementById("global-status-indicator");
const globalStatusText = document.getElementById("global-status-text");

// On Load
document.addEventListener("DOMContentLoaded", () => {
    // Load state from localStorage first before any elements or previews are initialized
    loadStateFromLocalStorage();

    initTabs();
    loadAccounts();
    initDragAndDrop();
    initFormHandlers();
    initCampaignControls();
    initPasswordToggle(); // Enable password show/hide eye toggle
    initSheetTabs(); // Initialize Google Sheets / Local file tabs
    initSaveMapping(); // Initialize Save Mapping button & toasts
    checkActiveCampaignStatus(); // In case campaign was already running
    
    // Initialize Sheets History & Real-Time Glow Preview
    loadSheetsHistory();
    initSheetsHistoryControls();
    initLiveComposerPreview();
    initExcludeToggle(); // Initialize exclude emailed toggle listener
    initFactoryReset(); // Initialize Factory Reset handler
    initShutdown(); // Initialize Server Shutdown handler

    // Initial summary sync
    updateCampaignSummary();
});

// 1. Tab Navigation Logic
function initTabs() {
    navButtons.forEach(btn => {
        btn.addEventListener("click", () => {
            const tabId = btn.getAttribute("data-tab");
            switchTab(tabId);
        });
    });
}

function switchTab(tabId) {
    // Toggle active classes on nav
    navButtons.forEach(btn => {
        if(btn.getAttribute("data-tab") === tabId) {
            btn.classList.add("active");
        } else {
            btn.classList.remove("active");
        }
    });

    // Toggle active panel
    tabPanels.forEach(panel => {
        if(panel.getAttribute("id") === `tab-${tabId}`) {
            panel.classList.add("active");
        } else {
            panel.classList.remove("active");
        }
    });

    state.activeTab = tabId;
    updateTabHeaders(tabId);
    
    // If opening campaign tab, update summary details
    if(tabId === "campaign") {
        updateCampaignSummary();
    }

    // Refresh history data automatically when user returns to Connect Worksheet tab
    if(tabId === "sheet") {
        refreshSheetSentData();
    }
}

function updateTabHeaders(tabId) {
    switch(tabId) {
        case "accounts":
            tabTitle.textContent = "Gmail Accounts Manager";
            tabSubtitle.textContent = "Add and manage your rotating Gmail SMTP credentials safely.";
            break;
        case "sheet":
            tabTitle.textContent = "Connect Worksheet";
            tabSubtitle.textContent = "Upload Excel or CSV files containing your contact database.";
            break;
        case "composer":
            tabTitle.textContent = "Email Draft Composer";
            tabSubtitle.textContent = "Draft your email template with dynamic personal tags.";
            break;
        case "campaign":
            tabTitle.textContent = "Campaign Dispatch Control";
            tabSubtitle.textContent = "Monitor your rotating multi-Gmail sending automation in real-time.";
            break;
    }
}

// 2. Accounts Management (Load, Save, Delete)
async function loadAccounts() {
    try {
        const res = await fetch("/api/accounts");
        const data = await res.json();
        if(data.error) {
            console.error("Failed to load accounts: ", data.error);
            return;
        }
        state.accounts = data;
        renderAccountsList();
        updateCampaignSummary(); // Sync combined quotas and capacity pipeline immediately
    } catch(err) {
        console.error("Network error loading accounts: ", err);
    }
}

function renderAccountsList() {
    const container = document.getElementById("accounts-list-container");
    if(!container) return;

    if(state.accounts.length === 0) {
        container.innerHTML = `
            <div class="empty-state">
                <i class="fa-solid fa-envelope-open-text"></i>
                <p>No Gmail accounts added yet. Add one to start rotating!</p>
            </div>
        `;
        return;
    }

    container.innerHTML = "";
    state.accounts.forEach(acc => {
        const card = document.createElement("div");
        card.className = "account-card";
        card.innerHTML = `
            <div class="acc-info">
                <h4>${acc.email}</h4>
                <p>
                    <span><i class="fa-solid fa-user-tag"></i> Alias: ${acc.sender_name || 'None'}</span>
                    <span><i class="fa-solid fa-gauge-high"></i> Limit: ${acc.max_emails} emails</span>
                </p>
            </div>
            <div class="acc-actions" style="display: flex; gap: 8px;">
                <button class="icon-btn btn-info edit-acc-btn" data-email="${acc.email}" title="Edit Account">
                    <i class="fa-solid fa-pen"></i>
                </button>
                <button class="icon-btn btn-danger delete-acc-btn" data-email="${acc.email}" title="Delete Account">
                    <i class="fa-solid fa-trash"></i>
                </button>
            </div>
        `;
        container.appendChild(card);
    });

    // Add event listeners to delete buttons
    document.querySelectorAll(".delete-acc-btn").forEach(btn => {
        btn.addEventListener("click", async () => {
            const email = btn.getAttribute("data-email");
            if(confirm(`Are you sure you want to remove ${email}?`)) {
                await deleteAccount(email);
            }
        });
    });

    // Add event listeners to edit buttons
    document.querySelectorAll(".edit-acc-btn").forEach(btn => {
        btn.addEventListener("click", () => {
            const email = btn.getAttribute("data-email");
            const account = state.accounts.find(acc => acc.email === email);
            if (account) {
                editAccount(account);
            }
        });
    });
}

function editAccount(account) {
    // Populate form fields
    document.getElementById("email").value = account.email;
    document.getElementById("email").setAttribute("readonly", true);
    document.getElementById("email").style.opacity = "0.7";
    document.getElementById("email").style.cursor = "not-allowed";
    
    document.getElementById("password").value = account.password;
    document.getElementById("sender_name").value = account.sender_name || "";
    document.getElementById("max_emails").value = account.max_emails || "50";
    
    // Visually change form header and save button
    const saveBtn = document.querySelector("#add-account-form button[type='submit']");
    saveBtn.innerHTML = `<i class="fa-solid fa-circle-check"></i> Update Gmail Account`;
    
    const cardTitle = document.querySelector("#tab-accounts .glass-card:first-child .card-header h3");
    cardTitle.innerHTML = `<i class="fa-solid fa-pen-to-square"></i> Edit Gmail Account`;
    
    // Add a "Cancel Edit" button if it doesn't exist
    let cancelBtn = document.getElementById("cancel-edit-btn");
    if(!cancelBtn) {
        cancelBtn = document.createElement("button");
        cancelBtn.type = "button";
        cancelBtn.id = "cancel-edit-btn";
        cancelBtn.className = "btn-secondary btn-block";
        cancelBtn.style.marginTop = "8px";
        cancelBtn.style.width = "100%";
        cancelBtn.innerHTML = `<i class="fa-solid fa-xmark"></i> Cancel Edit`;
        cancelBtn.addEventListener("click", resetAccountForm);
        
        saveBtn.parentNode.appendChild(cancelBtn);
    }
}

function resetAccountForm() {
    const form = document.getElementById("add-account-form");
    form.reset();
    
    // Re-enable email input
    const emailInput = document.getElementById("email");
    emailInput.removeAttribute("readonly");
    emailInput.style.opacity = "1";
    emailInput.style.cursor = "text";
    
    // Reset submit button text
    const saveBtn = document.querySelector("#add-account-form button[type='submit']");
    saveBtn.innerHTML = `<i class="fa-solid fa-circle-plus"></i> Save Gmail Account`;
    
    // Reset header
    const cardTitle = document.querySelector("#tab-accounts .glass-card:first-child .card-header h3");
    cardTitle.innerHTML = `<i class="fa-solid fa-plus"></i> Add Gmail Account`;
    
    // Set default values back
    document.getElementById("max_emails").value = "50";
    
    // Remove cancel button
    const cancelBtn = document.getElementById("cancel-edit-btn");
    if(cancelBtn) {
        cancelBtn.remove();
    }
}

async function deleteAccount(email) {
    try {
        const res = await fetch("/api/accounts/delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({email})
        });
        const data = await res.json();
        if(data.success) {
            // If we are currently editing this account, reset form
            if (document.getElementById("email").value === email && document.getElementById("email").hasAttribute("readonly")) {
                resetAccountForm();
            }
            loadAccounts();
        } else {
            alert("Error: " + data.error);
        }
    } catch(err) {
        console.error("Failed to delete account: ", err);
    }
}

function initFormHandlers() {
    const form = document.getElementById("add-account-form");
    form.addEventListener("submit", async (e) => {
        e.preventDefault();
        const email = document.getElementById("email").value.trim();
        const password = document.getElementById("password").value.trim();
        const sender_name = document.getElementById("sender_name").value.trim();
        const max_emails = document.getElementById("max_emails").value;

        try {
            const res = await fetch("/api/accounts", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    email, password, sender_name, max_emails
                })
            });
            const data = await res.json();
            if(data.success) {
                resetAccountForm();
                loadAccounts();
            } else {
                alert("Failed to save: " + data.error);
            }
        } catch(err) {
            console.error("Save account error: ", err);
        }
    });
}

// 3. Worksheet Uploader & Column Mapping
function initDragAndDrop() {
    const dropZone = document.getElementById("drop-zone");
    const fileInput = document.getElementById("sheet-file-input");
    const browseBtn = dropZone.querySelector(".btn-secondary");

    browseBtn.addEventListener("click", () => fileInput.click());

    fileInput.addEventListener("change", (e) => {
        if(e.target.files.length > 0) {
            uploadFile(e.target.files[0]);
        }
    });

    dropZone.addEventListener("dragover", (e) => {
        e.preventDefault();
        dropZone.classList.add("dragover");
    });

    ["dragleave", "drop"].forEach(event => {
        dropZone.addEventListener(event, () => {
            dropZone.classList.remove("dragover");
        });
    });

    dropZone.addEventListener("drop", (e) => {
        e.preventDefault();
        if(e.dataTransfer.files.length > 0) {
            uploadFile(e.dataTransfer.files[0]);
        }
    });

    // Remove file button
    document.getElementById("remove-file-btn").addEventListener("click", () => {
        state.uploadedFilename = "";
        state.sheetDisplayName = "";
        state.columns = [];
        state.totalRows = 0;
        state.sheetType = "";
        state.isHistorical = false;
        state.sentCount = 0;
        state.excludeEmailed = true;
        
        const excludeToggle = document.getElementById("exclude-emailed-toggle");
        if (excludeToggle) excludeToggle.checked = true;
        const sentEmailsPanel = document.getElementById("sent-emails-panel");
        if (sentEmailsPanel) sentEmailsPanel.style.display = "none";
        
        document.getElementById("file-details-container").style.setProperty("display", "none", "important");
        dropZone.style.setProperty("display", "flex", "important");
        fileInput.value = "";
        
        // Reset column select fields
        const emailSelect = document.getElementById("email-col-select");
        const nameSelect = document.getElementById("name-col-select");
        if (emailSelect) {
            emailSelect.innerHTML = `<option value="" disabled selected>Select email column...</option>`;
            emailSelect.value = "";
        }
        if (nameSelect) {
            nameSelect.innerHTML = `<option value="" disabled selected>Select name column...</option>`;
            nameSelect.value = "";
        }

        // Clear stale limits to trigger safe capacity calculation fallback
        const limitInput = document.getElementById("campaign-limit");
        if(limitInput) limitInput.value = "";

        loadSheetsHistory(); // Reload and re-show history dropdown
        saveStateToLocalStorage();
        updateCampaignSummary();
    });
}

async function uploadFile(file) {
    const formData = new FormData();
    formData.append("file", file);

    const dropZone = document.getElementById("drop-zone");
    dropZone.innerHTML = `
        <i class="fa-solid fa-spinner fa-spin drop-icon"></i>
        <h4>Parsing worksheet leads...</h4>
        <p>Please wait, analyzing rows and headings</p>
    `;

    try {
        const res = await fetch("/api/upload", {
            method: "POST",
            body: formData
        });
        const data = await res.json();
        
        // Reset drop zone appearance for future use
        dropZone.innerHTML = `
            <i class="fa-solid fa-file-excel drop-icon"></i>
            <h4>Drag and drop your spreadsheet here to connect</h4>
            <p>Supports offline .xlsx, .xls, and .csv files securely</p>
            <span class="btn-secondary">Connect Local Sheet</span>
        `;
        // Re-attach listener
        dropZone.querySelector(".btn-secondary").addEventListener("click", () => {
            document.getElementById("sheet-file-input").click();
        });

        if(data.success) {
            state.uploadedFilename = data.filename;
            state.sheetDisplayName = file.name;
            state.columns = data.columns;
            state.totalRows = data.total_rows;
            state.sentCount = data.sent_count || 0;
            state.sheetType = "local";
            state.isHistorical = false;
            state.excludeEmailed = true;

            const excludeToggle = document.getElementById("exclude-emailed-toggle");
            if (excludeToggle) excludeToggle.checked = true;

            // Hide sent emails table and exclude toggle panel since this is a new file upload
            const sentEmailsPanel = document.getElementById("sent-emails-panel");
            if (sentEmailsPanel) sentEmailsPanel.style.display = "none";

            // Show details panel
            dropZone.style.display = "none";
            document.getElementById("file-details-container").style.display = "flex";
            document.getElementById("uploaded-filename").innerHTML = `<i class="fa-solid fa-file-excel" style="color: #10b981; margin-right: 4px;"></i> ${file.name}`;
            const sentPill = state.sentCount > 0 ? ` <span style="color: #f59e0b; font-size: 11px; margin-left: 6px;"><i class="fa-solid fa-envelope-circle-check"></i> ${state.sentCount} already emailed</span>` : ``;
            document.getElementById("uploaded-rows-count").innerHTML = `<i class="fa-solid fa-users"></i> ${data.total_rows} recipients detected${sentPill}`;

            // Pre-fill campaign limit with total accounts daily allowed limit
            const totalAllowedLimit = state.accounts.reduce((sum, acc) => sum + parseInt(acc.max_emails || 50), 0);
            const limitInput = document.getElementById("campaign-limit");
            if(limitInput) limitInput.value = totalAllowedLimit;

            // Populate columns mapping drop-downs
            populateColumns(data.columns);
            loadSheetsHistory(); // Refresh history with newly uploaded sheet!
            saveStateToLocalStorage();
            updateCampaignSummary();
        } else {
            alert("Error: " + data.error);
        }
    } catch(err) {
        console.error("Upload failed: ", err);
        alert("Server communication error uploading spreadsheet.");
        // Reset view on crash
        dropZone.innerHTML = `
            <i class="fa-solid fa-cloud-arrow-up drop-icon"></i>
            <h4>Drag and drop your spreadsheet here</h4>
            <p>Supports .xlsx, .xls, and .csv files</p>
            <span class="btn-secondary">Browse File</span>
        `;
    }
}

function populateColumns(columns) {
    const emailSelect = document.getElementById("email-col-select");
    const nameSelect = document.getElementById("name-col-select");

    if(!emailSelect || !nameSelect) return;

    // Reset selection values explicitly to clear stale mappings
    emailSelect.value = "";
    nameSelect.value = "";

    // Clear previous
    emailSelect.innerHTML = `<option value="" disabled selected>Select email column...</option>`;
    nameSelect.innerHTML = `<option value="" disabled selected>Select name column...</option>`;

    columns.forEach(col => {
        const option1 = document.createElement("option");
        option1.value = col;
        option1.textContent = col;
        emailSelect.appendChild(option1);

        const option2 = document.createElement("option");
        option2.value = col;
        option2.textContent = col;
        nameSelect.appendChild(option2);
    });

    // Smart guessing algorithm for Email column
    // 1st pass: Look for strong/exact matches
    let guessedEmail = columns.find(c => {
        const lower = c.trim().toLowerCase();
        return lower === "email" || lower === "emails" || lower === "email address" || lower === "email addresses" || lower === "email_address" || lower === "emailid" || lower === "email id" || lower === "email_id" || lower === "mail";
    });
    
    // 2nd pass fallback: contains 'email' or 'mail'
    if (!guessedEmail) {
        guessedEmail = columns.find(c => {
            const lower = c.trim().toLowerCase();
            return lower.includes("email") || lower.includes("mail");
        });
    }
    
    // 3rd pass fallback: contains 'address'
    if (!guessedEmail) {
        guessedEmail = columns.find(c => c.trim().toLowerCase().includes("address"));
    }
    
    if(guessedEmail) emailSelect.value = guessedEmail;

    // Smart guessing algorithm for Name column
    // 1st pass: Look for exact or strong matches
    let guessedName = columns.find(c => {
        const lower = c.trim().toLowerCase();
        return lower === "name" || lower === "names" || lower === "first name" || lower === "firstname" || lower === "full name" || lower === "fullname" || lower === "client name" || lower === "customer name" || lower === "lead name" || lower === "recipient name" || lower === "contact name";
    });
    
    // 2nd pass fallback: contains 'name'
    if (!guessedName) {
        guessedName = columns.find(c => c.trim().toLowerCase().includes("name"));
    }
    
    // 3rd pass fallback: contains 'client', 'contact', 'lead', or 'user'
    if (!guessedName) {
        guessedName = columns.find(c => {
            const lower = c.trim().toLowerCase();
            return lower.includes("client") || lower.includes("contact") || lower.includes("lead") || lower.includes("user");
        });
    }

    if(guessedName) nameSelect.value = guessedName;
}

// 4. Update Summary before Sending
function updateCampaignSummary() {
    document.getElementById("summary-accounts-count").textContent = `${state.accounts.length} Gmails connected`;
    
    // Calculate total combined limit of all configured accounts
    const totalAllowedLimit = state.accounts.reduce((sum, acc) => sum + parseInt(acc.max_emails || 50), 0);
    document.getElementById("summary-total-limit").textContent = `${totalAllowedLimit} emails`;
    
    // Effective leads accounting for exclude toggle
    const effectiveLeads = state.excludeEmailed ? Math.max(0, state.totalRows - state.sentCount) : state.totalRows;
    
    if(state.uploadedFilename) {
        const prettyName = state.sheetDisplayName || state.uploadedFilename;
        const excludeTag = (state.excludeEmailed && state.sentCount > 0) ? ` (${state.sentCount} excluded)` : ``;
        document.getElementById("summary-leads-count").textContent = `${effectiveLeads} leads to send${excludeTag} (${prettyName})`;
    } else {
        document.getElementById("summary-leads-count").innerHTML = `<span class="text-danger"><i class="fa-solid fa-triangle-exclamation"></i> No sheet connected</span>`;
    }

    const emailCol = document.getElementById("email-col-select").value;
    const nameCol = document.getElementById("name-col-select").value;
    if(emailCol && nameCol) {
        document.getElementById("summary-mapping").textContent = `Email: [${emailCol}] | Name: [${nameCol}]`;
    } else {
        document.getElementById("summary-mapping").innerHTML = `<span class="text-danger"><i class="fa-solid fa-triangle-exclamation"></i> Columns not mapped</span>`;
    }

    const subject = document.getElementById("email-subject").value.trim();
    const body = document.getElementById("email-body").value.trim();
    if(subject && body) {
        document.getElementById("summary-template").innerHTML = `<span class="text-success"><i class="fa-solid fa-circle-check"></i> Draft Ready</span>`;
    } else {
        document.getElementById("summary-template").innerHTML = `<span class="text-danger"><i class="fa-solid fa-triangle-exclamation"></i> Subject/Body empty</span>`;
    }
    
    // Render dynamic active Gmails capacity dashboard
    const quotaContainer = document.getElementById("accounts-quota-container");
    if (quotaContainer) {
        if (state.accounts.length === 0) {
            quotaContainer.innerHTML = `
                <div class="empty-state" style="padding: 16px 0;">
                    <p>No active Gmail accounts loaded. Add them in accounts tab!</p>
                </div>
            `;
        } else {
            quotaContainer.innerHTML = "";
            const colors = ["#6366f1", "#8b5cf6", "#10b981", "#0ea5e9", "#f59e0b"];
            state.accounts.forEach((acc, i) => {
                const card = document.createElement("div");
                card.className = "quota-account-card";
                
                const limit = parseInt(acc.max_emails || 50);
                const share = totalAllowedLimit > 0 ? Math.round((limit / totalAllowedLimit) * 100) : 0;
                const color = colors[i % colors.length];
                
                card.innerHTML = `
                    <div class="quota-header-info">
                        <span class="email"><i class="fa-solid fa-envelope" style="color: ${color}; margin-right: 6px;"></i>${acc.email}</span>
                        <span class="limit">${limit} / day (${share}%)</span>
                    </div>
                    <div class="quota-progress-track">
                        <div class="quota-progress-bar" style="width: ${share}%; background: ${color}; box-shadow: 0 0 8px ${color}80;"></div>
                    </div>
                `;
                quotaContainer.appendChild(card);
            });
        }
    }
    
    // Render dynamic interactive flowchart nodes
    const flowSheetName = document.getElementById("flow-sheet-name");
    const flowSheetRows = document.getElementById("flow-sheet-rows");
    const flowSheetBadge = document.getElementById("flow-sheet-badge");
    const flowEngineLimit = document.getElementById("flow-engine-limit");
    const flowAllowedCount = document.getElementById("flow-allowed-count");
    const flowRemainingCount = document.getElementById("flow-remaining-count");
    
    if (flowSheetName) {
        if (state.uploadedFilename) {
            const prettyName = state.sheetDisplayName || state.uploadedFilename;
            flowSheetName.textContent = prettyName.length > 28 ? prettyName.substring(0, 25) + "..." : prettyName;
            flowSheetRows.textContent = `${effectiveLeads} contacts to send`;
            flowSheetBadge.textContent = `${effectiveLeads} Leads`;
        } else {
            flowSheetName.textContent = "Worksheet Leads";
            flowSheetRows.textContent = "No sheet connected";
            flowSheetBadge.textContent = "0 Leads";
        }
    }
    
    if (flowEngineLimit) {
        flowEngineLimit.textContent = `Max ${totalAllowedLimit} / Day`;
    }
    
    let allowedToday = Math.min(effectiveLeads, totalAllowedLimit);
    const limitInput = document.getElementById("campaign-limit");
    if (limitInput && limitInput.value) {
        const customLimit = parseInt(limitInput.value);
        if (!isNaN(customLimit) && customLimit > 0) {
            allowedToday = Math.min(allowedToday, customLimit);
        }
    }

    if (flowAllowedCount) {
        flowAllowedCount.textContent = `${allowedToday} Leads`;
    }
    
    if (flowRemainingCount) {
        const remainingLeads = Math.max(0, effectiveLeads - allowedToday);
        flowRemainingCount.textContent = `${remainingLeads} Leads`;
    }
    
    // Run limit validation
    validateCampaignLimits();

    // Render the active queue table in real-time
    renderPendingQueueTableOnly();
}

// Validate campaign limits vs account combined capacity
function validateCampaignLimits() {
    const totalAllowedLimit = state.accounts.reduce((sum, acc) => sum + parseInt(acc.max_emails || 50), 0);
    const limitInput = document.getElementById("campaign-limit");
    const warningBox = document.getElementById("campaign-limit-warning");
    const warningText = document.getElementById("warning-text");
    const startBtn = document.getElementById("start-campaign-btn");
    
    if(!limitInput) return true;

    // Effective leads considering exclude toggle
    const effectiveLeads = state.excludeEmailed ? Math.max(0, state.totalRows - state.sentCount) : state.totalRows;

    // Set placeholder depending on rows
    if (effectiveLeads > 0) {
        limitInput.placeholder = `All ${effectiveLeads} leads`;
    } else {
        limitInput.placeholder = "Enter number of emails";
    }

    let campaignLimit = parseInt(limitInput.value);
    
    // Case 1: Exceeded maximum capacity allowed explicitly
    if (campaignLimit > totalAllowedLimit) {
        warningBox.style.display = "block";
        warningBox.className = "alert-box danger-alert";
        warningBox.style.borderColor = "var(--danger)";
        warningBox.style.background = "var(--danger-bg)";
        warningText.innerHTML = `<i class="fa-solid fa-circle-xmark" style="color: var(--danger); margin-right: 6px;"></i><strong>Limit Exceeded:</strong> Aapne <strong>${campaignLimit}</strong> emails select kiye hain, par aapke accounts ki daily capacity <strong>${totalAllowedLimit}</strong> emails hi hai (${state.accounts.map(a => `${a.email} [${a.max_emails}]`).join(', ')}). Please maximum daily limit ke andar input karein!`;
        startBtn.setAttribute("disabled", true);
        startBtn.style.opacity = "0.5";
        startBtn.style.cursor = "not-allowed";
        return false;
    } 
    // Case 2: Effective leads exceed maximum capacity and campaign limit is blank
    else if (effectiveLeads > totalAllowedLimit && (isNaN(campaignLimit) || campaignLimit <= 0)) {
        warningBox.style.display = "block";
        warningBox.className = "alert-box warning-alert";
        warningBox.style.borderColor = "var(--secondary)";
        warningBox.style.background = "rgba(139, 92, 246, 0.1)";
        const excludeNote = state.excludeEmailed && state.sentCount > 0 ? ` (${state.sentCount} already emailed excluded)` : ``;
        warningText.innerHTML = `<i class="fa-solid fa-triangle-exclamation" style="color: var(--secondary); margin-right: 6px;"></i><strong>Auto-Capping Safety Warning:</strong> Aapki connected sheet mein total <strong>${effectiveLeads}</strong> effective emails hain${excludeNote}, but aapki daily configured quota active accounts ko mila kar total <strong>${totalAllowedLimit}</strong> emails hi hai. Agar aap start karenge to <strong>${totalAllowedLimit}</strong> emails bhejte hi campaign sequence automatically ruk jayega.`;
        startBtn.removeAttribute("disabled");
        startBtn.style.opacity = "1";
        startBtn.style.cursor = "pointer";
        return true;
    } 
    // Case 3: Clear standard
    else {
        warningBox.style.display = "none";
        startBtn.removeAttribute("disabled");
        startBtn.style.opacity = "1";
        startBtn.style.cursor = "pointer";
        return true;
    }
}

// 5. Campaign Dispatch Controls & Live Monitoring
function initCampaignControls() {
    const startBtn = document.getElementById("start-campaign-btn");
    const stopBtn = document.getElementById("stop-campaign-btn");
    const clearLogsBtn = document.getElementById("clear-logs-btn");
    const limitInput = document.getElementById("campaign-limit");
    const goBackBtn = document.getElementById("go-back-campaign-btn");

    startBtn.addEventListener("click", startCampaign);
    stopBtn.addEventListener("click", stopCampaign);
    clearLogsBtn.addEventListener("click", () => {
        document.getElementById("logs-terminal-viewport").innerHTML = "";
        state.lastLogCount = 0;
    });

    if (goBackBtn) {
        goBackBtn.addEventListener("click", () => {
            resetCampaignToReady();
            switchTab("sheet");
        });
    }

    if(limitInput) {
        limitInput.addEventListener("input", () => {
            updateCampaignSummary();
        });
    }
}

async function startCampaign() {
    // Form Validations
    if(state.accounts.length === 0) {
        alert("Please add at least one Gmail account first!");
        switchTab("accounts");
        return;
    }
    if(!state.uploadedFilename) {
        alert("Please connect a spreadsheet worksheet first!");
        switchTab("sheet");
        return;
    }

    const emailCol = document.getElementById("email-col-select").value;
    const nameCol = document.getElementById("name-col-select").value;
    if(!emailCol || !nameCol) {
        alert("Please map spreadsheet columns first!");
        switchTab("sheet");
        return;
    }

    const subject = document.getElementById("email-subject").value.trim();
    const body = document.getElementById("email-body").value.trim();
    if(!subject || !body) {
        alert("Please write your email subject and body first!");
        switchTab("composer");
        return;
    }

    // Validate the campaign sending limits vs accounts capacity before launching
    if(!validateCampaignLimits()) {
        alert("Limit Exceeded! Please adjust the campaign limit to fit within your active Gmail accounts' capacity.");
        return;
    }

    const startBtn = document.getElementById("start-campaign-btn");
    startBtn.setAttribute("disabled", true);
    startBtn.style.opacity = "0.5";
    startBtn.style.cursor = "not-allowed";
    startBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Launching Campaign...`;

    const delay = document.getElementById("campaign-delay").value;
    const limitVal = parseInt(document.getElementById("campaign-limit").value);
    const campaignLimit = (isNaN(limitVal) || limitVal <= 0) ? null : limitVal;

    try {
        const res = await fetch("/api/send", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                filename: state.uploadedFilename,
                email_column: emailCol,
                name_column: nameCol,
                subject,
                body,
                delay,
                limit: campaignLimit,
                exclude_already_sent: state.excludeEmailed
            })
        });
        const data = await res.json();
        if(data.success) {
            // Launch UI Progress screen smoothly and robustly with high priority styling
            const readyView = document.getElementById("campaign-ready-view");
            const progressView = document.getElementById("campaign-progress-view");
            
            if(readyView) readyView.style.setProperty("display", "none", "important");
            if(progressView) progressView.style.setProperty("display", "flex", "important");
            
            // Start Polling Status
            startStatusPolling();
        } else {
            alert("Launch Failed: " + data.error);
            startBtn.removeAttribute("disabled");
            startBtn.style.opacity = "1";
            startBtn.style.cursor = "pointer";
            startBtn.innerHTML = `<i class="fa-solid fa-circle-play"></i> Start Sending Campaign`;
        }
    } catch(err) {
        console.error("Start campaign error: ", err);
        alert("Launch Failed: Network communication error with local server.");
        startBtn.removeAttribute("disabled");
        startBtn.style.opacity = "1";
        startBtn.style.cursor = "pointer";
        startBtn.innerHTML = `<i class="fa-solid fa-circle-play"></i> Start Sending Campaign`;
    }
}

async function stopCampaign() {
    if(confirm("Are you sure you want to stop this email campaign immediately?")) {
        try {
            const res = await fetch("/api/stop", {method: "POST"});
            const data = await res.json();
            if(data.success) {
                document.getElementById("progress-title-text").innerHTML = `<i class="fa-solid fa-ban text-danger"></i> Stopping Campaign...`;
            } else {
                alert("Error stopping: " + data.error);
            }
        } catch(err) {
            console.error("Failed to stop: ", err);
        }
    }
}
function resetCampaignToReady() {
    // Clear redirect timer
    if (state.redirectTimeout) {
        clearTimeout(state.redirectTimeout);
        state.redirectTimeout = null;
    }
    // Safe guard: strictly kill background intervals
    if (state.pollInterval) {
        clearInterval(state.pollInterval);
        state.pollInterval = null;
    }
    
    const progressView = document.getElementById("campaign-progress-view");
    const readyView = document.getElementById("campaign-ready-view");
    
    if (progressView) progressView.style.setProperty("display", "none", "important");
    if (readyView) readyView.style.setProperty("display", "flex", "important");
    
    // Reset stats view
    document.getElementById("campaign-progress-bar").style.width = "0%";
    const viewport = document.getElementById("logs-terminal-viewport");
    if (viewport) viewport.innerHTML = "";
    state.lastLogCount = 0;
    
    // Restore submit button text on launch screen
    const startBtn = document.getElementById("start-campaign-btn");
    if(startBtn) {
        startBtn.removeAttribute("disabled");
        startBtn.style.opacity = "1";
        startBtn.style.cursor = "pointer";
        startBtn.innerHTML = `<i class="fa-solid fa-circle-play"></i> Start Sending Campaign`;
    }
    
    // Hide Go Back button and show Stop Campaign button
    const goBackBtn = document.getElementById("go-back-campaign-btn");
    if (goBackBtn) goBackBtn.style.display = "none";
    const stopBtn = document.getElementById("stop-campaign-btn");
    if (stopBtn) {
        stopBtn.style.display = "block";
        stopBtn.removeAttribute("disabled");
        stopBtn.style.opacity = "1";
    }
    
    // Remove previous reset buttons if any
    const resetBtn = document.querySelector("#campaign-progress-view .btn-secondary");
    if(resetBtn) resetBtn.remove();
    
    updateCampaignSummary(); // Refresh capacities and flowchart safely!
}


function startStatusPolling() {
    if(state.pollInterval) clearInterval(state.pollInterval);
    state.lastLogCount = 0;
    
    // Status visual settings
    globalStatusIndicator.className = "status-indicator running";
    globalStatusText.textContent = "Campaign Sending...";

    state.pollInterval = setInterval(pollCampaignStatus, 1500);
}

async function pollCampaignStatus() {
    try {
        const res = await fetch("/api/status");
        const data = await res.json();
        if (!data) return;

        const status = data.status || "idle";
        const total = data.total_emails || 0;
        const sent = data.sent_count || 0;
        const success = data.success_count || 0;
        const fail = data.fail_count || 0;

        // Update stats
        document.getElementById("stat-total").textContent = total;
        document.getElementById("stat-processed").textContent = sent;
        document.getElementById("stat-success").textContent = success;
        document.getElementById("stat-fail").textContent = fail;

        // Calculate progress percentage
        let percent = 0;
        if(total > 0) {
            percent = Math.round((sent / total) * 100);
        }
        document.getElementById("campaign-progress-bar").style.width = `${percent}%`;

        // Update visual details
        const progressSubtext = document.getElementById("progress-status-subtext");
        if(status === "sending") {
            progressSubtext.innerHTML = `Sending to: <strong class="text-info">${data.current_recipient || ''}</strong> | Sender active: <strong>${data.current_sender || ''}</strong>`;
        }

        // Render dynamic terminal logs
        const viewport = document.getElementById("logs-terminal-viewport");
        const logsList = data.logs || [];
        if(logsList.length > state.lastLogCount) {
            const newLogs = logsList.slice(state.lastLogCount);
            newLogs.forEach(log => {
                const line = document.createElement("p");
                line.className = `log-line ${log.type}`;
                line.innerHTML = `<span class="log-time">[${log.time || ''}]</span> <span class="log-badge ${log.type}">${(log.type || 'info').toUpperCase()}</span> <span class="log-msg">${escapeHtml(log.message || '')}</span>`;
                viewport.appendChild(line);
            });
            state.lastLogCount = logsList.length;
            // Scroll to bottom
            viewport.scrollTop = viewport.scrollHeight;
        }

        // Check if finished
        if(status === "completed" || status === "stopped" || status === "idle") {
            clearInterval(state.pollInterval);
            state.pollInterval = null;

            // Reset indicators
            globalStatusIndicator.className = "status-indicator idle";
            globalStatusText.textContent = "System Idle";

            if(status === "idle") {
                resetCampaignToReady();
                return;
            }

            const titleText = document.getElementById("progress-title-text");
            if(status === "completed") {
                titleText.innerHTML = `<i class="fa-solid fa-circle-check text-success"></i> Campaign Completed successfully!`;
                progressSubtext.textContent = "All mapped leads have been dispatched safely.";
            } else if(status === "stopped") {
                titleText.innerHTML = `<i class="fa-solid fa-circle-exclamation text-danger"></i> Campaign Terminated`;
                progressSubtext.textContent = "Campaign was aborted by the user before finishing.";
            }

            // Show Go Back button next to stop button, hide stop button
            const goBackBtn = document.getElementById("go-back-campaign-btn");
            if (goBackBtn) goBackBtn.style.display = "block";
            const stopBtn = document.getElementById("stop-campaign-btn");
            if (stopBtn) {
                stopBtn.style.display = "none"; // Hide Stop button since campaign is done!
            }

            // Auto-redirect to Connect Worksheet after 30 seconds
            if (status === "completed") {
                if (state.redirectTimeout) {
                    clearTimeout(state.redirectTimeout);
                }
                state.redirectTimeout = setTimeout(() => {
                    resetCampaignToReady();
                    switchTab("sheet");
                }, 30000);
            }
            
            // Add a reset button back to ready screen
            setTimeout(() => {
                const resetBtn = document.createElement("button");
                resetBtn.className = "btn-secondary";
                resetBtn.style.marginTop = "16px";
                resetBtn.innerHTML = `<i class="fa-solid fa-rotate-left"></i> Launch Another Campaign`;
                resetBtn.addEventListener("click", () => {
                    resetCampaignToReady();
                });
                // Remove previous reset buttons if any
                const existingReset = progressSubtext.parentNode.querySelector(".btn-secondary");
                if(!existingReset) {
                    progressSubtext.parentNode.appendChild(resetBtn);
                }
            }, 1000);
        }
    } catch(err) {
        console.error("Status polling failed: ", err);
    }
}

// Check active campaign in case page is refreshed
async function checkActiveCampaignStatus() {
    try {
        const res = await fetch("/api/status");
        const data = await res.json();
        if(data.status === "sending") {
            // Re-show panel
            switchTab("campaign");
            const readyView = document.getElementById("campaign-ready-view");
            const progressView = document.getElementById("campaign-progress-view");
            if(readyView) readyView.style.setProperty("display", "none", "important");
            if(progressView) progressView.style.setProperty("display", "flex", "important");
            startStatusPolling();
        }
    } catch(err) {
        console.error("Failed checking system status on startup: ", err);
    }
}

// Password toggle show/hide utility
function initPasswordToggle() {
    const togglePassword = document.getElementById("toggle-password");
    const passwordInput = document.getElementById("password");
    if(togglePassword && passwordInput) {
        togglePassword.addEventListener("click", () => {
            const type = passwordInput.getAttribute("type") === "password" ? "text" : "password";
            passwordInput.setAttribute("type", type);
            if(type === "text") {
                togglePassword.classList.remove("fa-eye-slash");
                togglePassword.classList.add("fa-eye");
            } else {
                togglePassword.classList.remove("fa-eye");
                togglePassword.classList.add("fa-eye-slash");
            }
        });
    }
}

// Google Sheets and Local Files Connection Tab switcher and Sync logic
function initSheetTabs() {
    const btnGsheet = document.getElementById("btn-type-gsheet");
    const btnLocal = document.getElementById("btn-type-local");
    const panelGsheet = document.getElementById("panel-gsheet");
    const panelLocal = document.getElementById("panel-local");
    const connectGsheetBtn = document.getElementById("connect-gsheet-btn");
    const gsheetUrlInput = document.getElementById("gsheet-url");

    if(btnGsheet && btnLocal) {
        btnGsheet.addEventListener("click", () => {
            btnGsheet.classList.add("active-type");
            btnLocal.classList.remove("active-type");
            panelGsheet.style.display = "block";
            panelLocal.style.display = "none";
        });

        btnLocal.addEventListener("click", () => {
            btnLocal.classList.add("active-type");
            btnGsheet.classList.remove("active-type");
            panelLocal.style.display = "block";
            panelGsheet.style.display = "none";
        });
    }

    if(connectGsheetBtn && gsheetUrlInput) {
        connectGsheetBtn.addEventListener("click", async () => {
            const url = gsheetUrlInput.value.trim();
            if(!url) {
                alert("Please enter a valid Google Sheet URL first!");
                return;
            }

            // Visual feedback - sync in progress
            connectGsheetBtn.setAttribute("disabled", true);
            connectGsheetBtn.style.opacity = "0.7";
            connectGsheetBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Syncing...`;

            try {
                const res = await fetch("/api/connect-gsheet", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({ url })
                });
                const data = await res.json();

                if(data.success) {
                    state.uploadedFilename = data.filename;
                    state.sheetDisplayName = "Connected Google Sheet";
                    state.columns = data.columns;
                    state.totalRows = data.total_rows;
                    state.sentCount = data.sent_count || 0;
                    state.sheetType = "gsheet";
                    state.isHistorical = false;
                    state.excludeEmailed = true;

                    const excludeToggle = document.getElementById("exclude-emailed-toggle");
                    if (excludeToggle) excludeToggle.checked = true;

                    // Hide sent emails table and exclude toggle panel since this is a new sheet connect
                    const sentEmailsPanel = document.getElementById("sent-emails-panel");
                    if (sentEmailsPanel) sentEmailsPanel.style.display = "none";

                    // Show dynamic connection details
                    document.getElementById("panel-gsheet").style.setProperty("display", "none", "important");
                    document.getElementById("panel-local").style.setProperty("display", "none", "important");
                    document.querySelector(".sheet-connect-type").style.setProperty("display", "none", "important");

                    document.getElementById("file-details-container").style.display = "flex";
                    document.getElementById("uploaded-filename").innerHTML = `<i class="fa-brands fa-google-drive" style="color: #34a853; margin-right: 4px;"></i> Connected Google Sheet`;
                    const gsSentPill = state.sentCount > 0 ? ` <span style="color: #f59e0b; font-size: 11px; margin-left: 6px;"><i class="fa-solid fa-envelope-circle-check"></i> ${state.sentCount} already emailed</span>` : ``;
                    document.getElementById("uploaded-rows-count").innerHTML = `<i class="fa-solid fa-users"></i> ${data.total_rows} active sync rows detected${gsSentPill}`;

                    // Pre-fill campaign limit with total accounts daily allowed limit
                    const totalAllowedLimit = state.accounts.reduce((sum, acc) => sum + parseInt(acc.max_emails || 50), 0);
                    const limitInput = document.getElementById("campaign-limit");
                    if(limitInput) limitInput.value = totalAllowedLimit;

                    // Populate columns mapping dropdown selectors
                    populateColumns(data.columns);
                    
                    // Reset inputs
                    gsheetUrlInput.value = "";
                    loadSheetsHistory(); // Refresh history with newly connected sheet!
                    saveStateToLocalStorage();
                    updateCampaignSummary();
                } else {
                    alert("Error: " + data.error);
                }
            } catch(err) {
                console.error("Gsheet connection failed: ", err);
                alert("Server communication error. Make sure your sheet is shared with 'Anyone with the link can view'!");
            } finally {
                // Restore button
                connectGsheetBtn.removeAttribute("disabled");
                connectGsheetBtn.style.opacity = "1";
                connectGsheetBtn.innerHTML = `<i class="fa-solid fa-circle-check"></i> Connect Sheet`;
            }
        });
    }

    // Adapt remove-file button to also restore connection tab selections
    const removeBtn = document.getElementById("remove-file-btn");
    if(removeBtn) {
        removeBtn.addEventListener("click", () => {
            document.querySelector(".sheet-connect-type").style.display = "flex";
            
            // Re-show panel based on active selection
            if(btnGsheet.classList.contains("active-type")) {
                panelGsheet.style.display = "block";
                panelLocal.style.display = "none";
            } else {
                panelLocal.style.display = "block";
                panelGsheet.style.display = "none";
            }
        });
    }
}

// 7. Premium Toast Popup Notification System
function showToast(message, type = "success") {
    const container = document.getElementById("toast-container");
    if (!container) return;
    
    const toast = document.createElement("div");
    toast.className = `toast-notification ${type}`;
    
    const iconClass = type === "success" ? "fa-circle-check" : "fa-triangle-exclamation";
    toast.innerHTML = `
        <i class="fa-solid ${iconClass}"></i>
        <span>${message}</span>
    `;
    
    container.appendChild(toast);
    
    // Automatically remove toast from DOM after animations complete
    setTimeout(() => {
        toast.remove();
    }, 3400);
}

// 8. Save Mapping click listener and transition animation
function initSaveMapping() {
    const saveMappingBtn = document.getElementById("save-mapping-btn");
    const emailSelect = document.getElementById("email-col-select");
    const nameSelect = document.getElementById("name-col-select");

    if (emailSelect) {
        emailSelect.addEventListener("change", () => {
            saveStateToLocalStorage();
            if (state.isHistorical && state.uploadedFilename) {
                fetchSheetRecipientsList(state.uploadedFilename, emailSelect.value);
            } else {
                updateCampaignSummary();
            }
        });
    }
    if (nameSelect) {
        nameSelect.addEventListener("change", () => {
            saveStateToLocalStorage();
            updateCampaignSummary();
        });
    }

    if (saveMappingBtn) {
        saveMappingBtn.addEventListener("click", () => {
            const emailCol = document.getElementById("email-col-select").value;
            const nameCol = document.getElementById("name-col-select").value;
            
            if (!emailCol || !nameCol) {
                showToast("Oops! Please select both recipient email and name columns first.", "error");
                return;
            }
            
            // Show successful connection glassmorphic toast
            showToast("✓ Setup Successful! Sheet columns mapped and locked.", "success");
            saveStateToLocalStorage();
            updateCampaignSummary();
            
            // Visual accent lock
            const mappingCard = document.querySelector(".file-details-card");
            if (mappingCard) {
                mappingCard.style.borderColor = "rgba(16, 185, 129, 0.4)";
                setTimeout(() => {
                    mappingCard.style.borderColor = "var(--glass-border)";
                }, 2000);
            }
            
            // Redirect to Draft Composer after 1.2 seconds of animation delight
            setTimeout(() => {
                switchTab("composer");
                const subjectField = document.getElementById("email-subject");
                if (subjectField) subjectField.focus();
            }, 1200);
        });
    }
}

// 9. Google Sheets and Local Files Connection History Management
let sheetsHistory = [];

async function loadSheetsHistory() {
    try {
        const res = await fetch("/api/sheets");
        const data = await res.json();
        if(data.error) {
            console.error("Failed to load sheets history: ", data.error);
            return;
        }
        sheetsHistory = data;
        renderSheetsHistoryDropdown();
    } catch(err) {
        console.error("Network error loading sheets history: ", err);
    }
}

function renderSheetsHistoryDropdown() {
    const section = document.getElementById("sheets-history-section");
    const select = document.getElementById("sheets-history-select");
    if(!section || !select) return;

    if(sheetsHistory.length === 0) {
        section.style.display = "none";
        return;
    }

    select.innerHTML = `<option value="" disabled selected>Choose a previously connected sheet...</option>`;
    sheetsHistory.forEach(s => {
        const opt = document.createElement("option");
        opt.value = s.filename;
        
        const dateStr = new Date(s.timestamp * 1000).toLocaleString();
        const sentCount = s.sent_count || 0;
        const emailedTag = sentCount > 0 ? ` [${sentCount} emailed]` : ``;
        let label = "";
        const rawDisplayName = s.display_name || s.filename || "Untitled Sheet";
        if(s.type === "gsheet") {
            label = `[Google Sheet] Sync URL (${s.total_rows} rows)${emailedTag} - Connected: ${dateStr}`;
        } else {
            const displayName = rawDisplayName.length > 25 ? rawDisplayName.substring(0, 22) + "..." : rawDisplayName;
            label = `[Local File] ${displayName} (${s.total_rows} rows)${emailedTag} - Uploaded: ${dateStr}`;
        }
        opt.textContent = label;
        select.appendChild(opt);
    });

    section.style.display = "block";
}

function initSheetsHistoryControls() {
    const loadBtn = document.getElementById("load-history-sheet-btn");
    const select = document.getElementById("sheets-history-select");

    const loadHistoricalSheet = (filename) => {
        if(!filename) return;

        const sheet = sheetsHistory.find(s => s.filename === filename);
        if(!sheet) {
            alert("Selected sheet configuration could not be found!");
            return;
        }

        // Pre-fill campaign limit with total accounts daily allowed limit
        const totalAllowedLimit = state.accounts.reduce((sum, acc) => sum + parseInt(acc.max_emails || 50), 0);
        const limitInput = document.getElementById("campaign-limit");
        if(limitInput) limitInput.value = totalAllowedLimit;

        // Load sheet to active state
        state.uploadedFilename = sheet.filename;
        state.sheetDisplayName = sheet.display_name || sheet.filename || "Untitled Sheet";
        state.columns = sheet.columns || [];
        state.totalRows = sheet.total_rows || 0;
        state.sentCount = sheet.sent_count || 0;
        state.sheetType = sheet.type || "local";
        state.isHistorical = true;
        state.excludeEmailed = true;

        const excludeToggle = document.getElementById("exclude-emailed-toggle");
        if (excludeToggle) excludeToggle.checked = true;

        // Show exclude toggle panel and load detailed logs
        fetchAndRenderSentEmails(sheet.filename);

        // Hide panels
        document.getElementById("panel-gsheet").style.setProperty("display", "none", "important");
        document.getElementById("panel-local").style.setProperty("display", "none", "important");
        if(document.querySelector(".sheet-connect-type")) {
            document.querySelector(".sheet-connect-type").style.setProperty("display", "none", "important");
        }

        // Display Details
        document.getElementById("file-details-container").style.display = "flex";
        const histSentPill = state.sentCount > 0 ? ` <span style="color: #f59e0b; font-size: 11px; margin-left: 6px;"><i class="fa-solid fa-envelope-circle-check"></i> ${state.sentCount} already emailed</span>` : ``;
        if(state.sheetType === "gsheet") {
            document.getElementById("uploaded-filename").innerHTML = `<i class="fa-brands fa-google-drive" style="color: #34a853; margin-right: 4px;"></i> Connected Google Sheet`;
            document.getElementById("uploaded-rows-count").innerHTML = `<i class="fa-solid fa-users"></i> ${state.totalRows} active sync rows detected${histSentPill}`;
        } else {
            document.getElementById("uploaded-filename").innerHTML = `<i class="fa-solid fa-file-excel" style="color: #10b981; margin-right: 4px;"></i> ${state.sheetDisplayName}`;
            document.getElementById("uploaded-rows-count").innerHTML = `<i class="fa-solid fa-users"></i> ${state.totalRows} recipients detected${histSentPill}`;
        }

        // Populate columns mapping
        populateColumns(state.columns);

        // Fetch recipient list to build queue table
        const emailCol = document.getElementById("email-col-select").value;
        if (emailCol) {
            fetchSheetRecipientsList(state.uploadedFilename, emailCol);
        }

        showToast("✓ Sheet re-connected successfully from history!", "success");
        saveStateToLocalStorage();
        updateCampaignSummary();
    };

    if(select) {
        select.addEventListener("change", () => {
            loadHistoricalSheet(select.value);
        });
    }

    if(loadBtn && select) {
        loadBtn.addEventListener("click", () => {
            const filename = select.value;
            if(!filename) {
                alert("Please select a sheet from the history list first!");
                return;
            }
            loadHistoricalSheet(filename);
        });
    }
}

// 10. Exclude Successfully Emailed Leads Toggle
function initExcludeToggle() {
    const toggle = document.getElementById("exclude-emailed-toggle");
    if (!toggle) return;

    updateExcludeEmailsVisualState();

    toggle.addEventListener("change", () => {
        state.excludeEmailed = toggle.checked;
        saveStateToLocalStorage();
        updateCampaignSummary(); // Dynamically recalculate all limits, flowchart, and warnings
        updateExcludeEmailsVisualState();

        if (toggle.checked) {
            showToast("✓ Filters Enabled: Pehle send ho chuke leads skip honge!", "success");
        } else {
            showToast("⚠ Filters Disabled: Sabhi leads ko email send kiya jayega!", "warning");
        }
    });
}

// Helper to visually update container styling based on toggle status
function updateExcludeEmailsVisualState() {
    const toggle = document.getElementById("exclude-emailed-toggle");
    const container = document.getElementById("exclude-emails-container");
    if (!toggle || !container) return;

    if (toggle.checked) {
        container.style.borderColor = "rgba(99, 102, 241, 0.5)";
        container.style.background = "rgba(99, 102, 241, 0.12)";
        container.style.boxShadow = "0 0 15px rgba(99, 102, 241, 0.15)";
    } else {
        container.style.borderColor = "rgba(255, 255, 255, 0.08)";
        container.style.background = "rgba(255, 255, 255, 0.02)";
        container.style.boxShadow = "none";
    }
}

// Helper to load sheet recipients list dynamically
async function fetchSheetRecipientsList(filename, emailCol) {
    if (!filename || !emailCol) return;
    try {
        const res = await fetch(`/api/sheet-recipients?filename=${encodeURIComponent(filename)}&email_column=${encodeURIComponent(emailCol)}`);
        const data = await res.json();
        if (!data.error) {
            state.sheetEmails = data.emails || [];
            updateCampaignSummary(); // Re-sync flowchart nodes, quotas, and pending queue table
        }
    } catch (err) {
        console.error("Failed to load sheet recipients list:", err);
    }
}

// Synchronously render the active pending emails queue list in real-time
function renderPendingQueueTableOnly() {
    const pendingPanel = document.getElementById("pending-emails-table-section");
    const tbody = document.getElementById("pending-emails-tbody");
    const countEl = document.getElementById("pending-emails-count");

    if (!state.isHistorical || !state.uploadedFilename || state.sheetEmails.length === 0) {
        if (pendingPanel) pendingPanel.style.display = "none";
        return;
    }

    const sentSet = new Set((state.sentEmails || []).map(e => e.toLowerCase().trim()));

    // Filter based on Exclude Toggle status
    let filteredEmails = [];
    if (state.excludeEmailed) {
        filteredEmails = state.sheetEmails.filter(email => !sentSet.has(email.toLowerCase().trim()));
    } else {
        filteredEmails = [...state.sheetEmails];
    }

    // Slice based on campaign limit or safety daily allowed limit
    const limitInput = document.getElementById("campaign-limit");
    const totalAllowedLimit = state.accounts.reduce((sum, acc) => sum + parseInt(acc.max_emails || 50), 0);
    let limit = totalAllowedLimit;
    if (limitInput && limitInput.value) {
        const customLimit = parseInt(limitInput.value);
        if (!isNaN(customLimit) && customLimit > 0) {
            limit = customLimit;
        }
    }
    
    const finalQueue = filteredEmails.slice(0, limit);

    if (pendingPanel) pendingPanel.style.display = "block";
    if (countEl) countEl.textContent = finalQueue.length;

    if (tbody) {
        tbody.innerHTML = "";
        if (finalQueue.length === 0) {
            const tr = document.createElement("tr");
            tr.innerHTML = `
                <td colspan="3" style="padding: 24px; text-align: center; color: #94a3b8; font-style: italic; background: rgba(255,255,255,0.01);">
                    <i class="fa-solid fa-hourglass-empty" style="font-size: 18px; color: #475569; margin-bottom: 6px; display: block;"></i>
                    No pending emails in the queue for this run.
                </td>
            `;
            tbody.appendChild(tr);
        } else {
            finalQueue.forEach((email, index) => {
                const tr = document.createElement("tr");
                tr.style.borderBottom = "1px solid rgba(255,255,255,0.04)";
                tr.style.background = index % 2 === 0 ? "rgba(255,255,255,0.01)" : "rgba(255,255,255,0.03)";
                
                tr.innerHTML = `
                    <td style="padding: 10px 12px; color: #94a3b8; font-weight: 500;">${index + 1}</td>
                    <td style="padding: 10px 12px; color: #f1f5f9; font-weight: 500; font-family: monospace;">${escapeHtml(email)}</td>
                    <td style="padding: 10px 12px; text-align: center;">
                        <span style="background: rgba(99, 102, 241, 0.12); color: #a5b4fc; border: 1px solid rgba(99, 102, 241, 0.25); border-radius: 6px; padding: 3px 8px; font-size: 11px; font-weight: 600; white-space: nowrap;">
                            <i class="fa-solid fa-clock-rotate-left"></i> Pending
                        </span>
                    </td>
                `;
                tbody.appendChild(tr);
            });
        }
    }
}

// 10.1 Fetch and Render Sent Emails detailed list and badges
async function fetchAndRenderSentEmails(filename) {
    if (!filename) return;

    const sentEmailsPanel = document.getElementById("sent-emails-panel");
    const excludeBadge = document.getElementById("exclude-badge");
    const excludeBadgeCount = document.getElementById("exclude-badge-count");
    const sentEmailsTableSection = document.getElementById("sent-emails-table-section");
    const sentEmailsCount = document.getElementById("sent-emails-count");
    const tbody = document.getElementById("sent-emails-tbody");

    // Make sure panel is visible because isHistorical is true
    if (sentEmailsPanel) {
        sentEmailsPanel.style.display = "block";
    }

    try {
        const res = await fetch(`/api/sent-emails?filename=${encodeURIComponent(filename)}`);
        const data = await res.json();
        
        if (data.error) {
            console.error("Failed to load sent emails history:", data.error);
            return;
        }

        const emails = data.emails || [];
        state.sentEmails = emails; // Cache sent emails list
        state.sentCount = data.count || 0;

        // Update counts in badges & details
        if (excludeBadgeCount) excludeBadgeCount.textContent = state.sentCount;
        if (sentEmailsCount) sentEmailsCount.textContent = state.sentCount;

        // Render sent list pill in the connection details block if elements are active
        const sentPill = state.sentCount > 0 ? ` <span style="color: #f59e0b; font-size: 11px; margin-left: 6px;"><i class="fa-solid fa-envelope-circle-check"></i> ${state.sentCount} already emailed</span>` : ``;
        const uploadedRowsCountEl = document.getElementById("uploaded-rows-count");
        if (uploadedRowsCountEl) {
            if (state.sheetType === "gsheet") {
                uploadedRowsCountEl.innerHTML = `<i class="fa-solid fa-users"></i> ${state.totalRows} active sync rows detected${sentPill}`;
            } else {
                uploadedRowsCountEl.innerHTML = `<i class="fa-solid fa-users"></i> ${state.totalRows} recipients detected${sentPill}`;
            }
        }

        // Show/hide exclude badge
        if (excludeBadge) {
            excludeBadge.style.display = state.sentCount > 0 ? "inline-block" : "none";
        }

        // Always show the table section for clarity when loaded from history
        if (sentEmailsTableSection) {
            sentEmailsTableSection.style.display = "block";
        }

        if (tbody) {
            tbody.innerHTML = "";
            if (emails.length === 0) {
                const tr = document.createElement("tr");
                tr.innerHTML = `
                    <td colspan="3" style="padding: 24px; text-align: center; color: #94a3b8; font-style: italic; background: rgba(255,255,255,0.01);">
                        <i class="fa-solid fa-envelope-open" style="font-size: 20px; color: #475569; margin-bottom: 8px; display: block;"></i>
                        Is sheet se abhi tak koi email nahi bheja gaya hai.
                    </td>
                `;
                tbody.appendChild(tr);
            } else {
                emails.forEach((email, index) => {
                    const tr = document.createElement("tr");
                    tr.style.borderBottom = "1px solid rgba(255,255,255,0.04)";
                    tr.style.background = index % 2 === 0 ? "rgba(255,255,255,0.01)" : "rgba(255,255,255,0.03)";
                    
                    tr.innerHTML = `
                        <td style="padding: 10px 14px; color: #94a3b8; font-weight: 500;">${index + 1}</td>
                        <td style="padding: 10px 14px; color: #f1f5f9; font-weight: 500; font-family: monospace;">${escapeHtml(email)}</td>
                        <td style="padding: 10px 14px; text-align: center;">
                            <span style="background: rgba(16, 185, 129, 0.12); color: #10b981; border: 1px solid rgba(16, 185, 129, 0.25); border-radius: 6px; padding: 3px 8px; font-size: 11px; font-weight: 600; white-space: nowrap;">
                                <i class="fa-solid fa-circle-check"></i> Emailed
                            </span>
                        </td>
                    `;
                    tbody.appendChild(tr);
                });
            }
        }

        updateExcludeEmailsVisualState();
        saveStateToLocalStorage();
        updateCampaignSummary(); // Recalculate summary details & warnings
    } catch (err) {
        console.error("Error fetching sent emails list:", err);
    }
}

// 10.2 Refresh sheet sent data when returning to Connect Worksheet tab
async function refreshSheetSentData() {
    // 1. Reload the general sheets history metadata to refresh the "[X emailed]" options
    await loadSheetsHistory();

    // 2. If we are currently viewing a sheet loaded from history, refresh its specific logs table and state sent count
    if (state.isHistorical && state.uploadedFilename) {
        await fetchAndRenderSentEmails(state.uploadedFilename);
    }
}

// 11. Live Personalization Glow Preview Renderer
function initLiveComposerPreview() {
    const subjectInput = document.getElementById("email-subject");
    const bodyInput = document.getElementById("email-body");
    
    if(subjectInput && bodyInput) {
        const updatePreview = () => {
            const subjectVal = subjectInput.value;
            const bodyVal = bodyInput.value;
            
            const subjectPreview = document.getElementById("preview-subject");
            const bodyPreview = document.getElementById("preview-body");
            
            if(subjectPreview) {
                if(subjectVal.trim()) {
                    subjectPreview.innerHTML = compilePersonalizationGlow(subjectVal);
                } else {
                    subjectPreview.innerHTML = `<span style="color: var(--text-muted); font-style: italic;">Subject preview is empty...</span>`;
                }
            }
            
            if(bodyPreview) {
                if(bodyVal.trim()) {
                    bodyPreview.innerHTML = compilePersonalizationGlow(bodyVal);
                } else {
                    bodyPreview.innerHTML = `<span style="color: var(--text-muted); font-style: italic;">Body preview is empty...</span>`;
                }
            }

            saveStateToLocalStorage();
            updateCampaignSummary();
        };
        
        subjectInput.addEventListener("input", updatePreview);
        bodyInput.addEventListener("input", updatePreview);
        
        // Render once on init
        updatePreview();
    }
}

function escapeHtml(text) {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#039;");
}

function compilePersonalizationGlow(text) {
    let escaped = escapeHtml(text);
    
    // Pattern 1: {{Placeholder}}
    escaped = escaped.replace(/\{\{([^}]+?)\}\}/g, '<span class="glow-pill"><i class="fa-solid fa-wand-magic-sparkles"></i> $1</span>');
    
    // Pattern 2: {Placeholder}
    escaped = escaped.replace(/\{([^}]+?)\}/g, '<span class="glow-pill"><i class="fa-solid fa-wand-magic-sparkles"></i> $1</span>');
    
    // Pattern 3: <Placeholder> (which was escaped to &lt;Placeholder&gt;)
    escaped = escaped.replace(/&lt;([^&]+?)&gt;/g, '<span class="glow-pill"><i class="fa-solid fa-wand-magic-sparkles"></i> $1</span>');
    
    return escaped;
}

// 12. Helper methods to persist state in browser's local storage
function saveStateToLocalStorage() {
    const emailSelect = document.getElementById("email-col-select");
    const nameSelect = document.getElementById("name-col-select");
    const subjectInput = document.getElementById("email-subject");
    const bodyInput = document.getElementById("email-body");

    const excludeToggle = document.getElementById("exclude-emailed-toggle");
    const dataToSave = {
        uploadedFilename: state.uploadedFilename,
        sheetDisplayName: state.sheetDisplayName,
        columns: state.columns,
        totalRows: state.totalRows,
        sentCount: state.sentCount,
        excludeEmailed: excludeToggle ? excludeToggle.checked : false,
        sheetType: state.sheetType,
        isHistorical: state.isHistorical,
        selectedEmailCol: emailSelect ? emailSelect.value : "",
        selectedNameCol: nameSelect ? nameSelect.value : "",
        subject: subjectInput ? subjectInput.value : "",
        body: bodyInput ? bodyInput.value : ""
    };
    localStorage.setItem("skmass_campaign_state", JSON.stringify(dataToSave));
}

function loadStateFromLocalStorage() {
    try {
        const saved = localStorage.getItem("skmass_campaign_state");
        if (!saved) return;
        
        const data = JSON.parse(saved);
        if (!data) return;
        
        // Restore exclude toggle state
        const excludeToggle = document.getElementById("exclude-emailed-toggle");
        if (excludeToggle) {
            if (data.excludeEmailed !== undefined) {
                excludeToggle.checked = data.excludeEmailed;
                state.excludeEmailed = data.excludeEmailed;
            } else {
                excludeToggle.checked = true;
                state.excludeEmailed = true;
            }
            updateExcludeEmailsVisualState();
        }
        
        if (data.uploadedFilename) {
            state.uploadedFilename = data.uploadedFilename;
            state.sheetDisplayName = data.sheetDisplayName || data.uploadedFilename;
            state.columns = data.columns || [];
            state.totalRows = data.totalRows || 0;
            state.sentCount = data.sentCount || 0;
            state.sheetType = data.sheetType || "local";
            state.isHistorical = data.isHistorical || false;
            
            if (state.isHistorical) {
                fetchAndRenderSentEmails(state.uploadedFilename);
            } else {
                const sentEmailsPanel = document.getElementById("sent-emails-panel");
                if (sentEmailsPanel) sentEmailsPanel.style.display = "none";
            }
            
            // Re-show file details panel
            document.getElementById("file-details-container").style.setProperty("display", "flex", "important");
            
            const btnGsheet = document.getElementById("btn-type-gsheet");
            const btnLocal = document.getElementById("btn-type-local");
            const panelGsheet = document.getElementById("panel-gsheet");
            const panelLocal = document.getElementById("panel-local");
            const connectType = document.querySelector(".sheet-connect-type");
            
            if (panelGsheet) panelGsheet.style.setProperty("display", "none", "important");
            if (panelLocal) panelLocal.style.setProperty("display", "none", "important");
            if (connectType) connectType.style.setProperty("display", "none", "important");
            
            const uploadedFilenameEl = document.getElementById("uploaded-filename");
            const uploadedRowsCountEl = document.getElementById("uploaded-rows-count");
            
            if (uploadedFilenameEl) {
                if (state.sheetType === "gsheet") {
                    uploadedFilenameEl.innerHTML = `<i class="fa-brands fa-google-drive" style="color: #34a853; margin-right: 4px;"></i> Connected Google Sheet`;
                } else {
                    const dispName = state.sheetDisplayName || state.uploadedFilename || "Connected Local File";
                    uploadedFilenameEl.innerHTML = `<i class="fa-solid fa-file-excel" style="color: #10b981; margin-right: 4px;"></i> ${dispName}`;
                }
            }
            if (uploadedRowsCountEl) {
                if (state.sheetType === "gsheet") {
                    uploadedRowsCountEl.innerHTML = `<i class="fa-solid fa-users"></i> ${state.totalRows} active sync rows detected`;
                } else {
                    uploadedRowsCountEl.innerHTML = `<i class="fa-solid fa-users"></i> ${state.totalRows} recipients detected`;
                }
            }
            
            // Populate mapping dropdowns
            populateColumns(state.columns);
            
            // Set selections
            if (data.selectedEmailCol) {
                document.getElementById("email-col-select").value = data.selectedEmailCol;
            }
            if (data.selectedNameCol) {
                document.getElementById("name-col-select").value = data.selectedNameCol;
            }

            // Pre-fill campaign limit with total accounts daily allowed limit if empty
            const totalAllowedLimit = state.accounts.reduce((sum, acc) => sum + parseInt(acc.max_emails || 50), 0);
            const limitInput = document.getElementById("campaign-limit");
            if (limitInput && !limitInput.value) {
                limitInput.value = totalAllowedLimit;
            }

            // Restore sheet emails list for queue table if historical sheet is active
            if (state.isHistorical && data.selectedEmailCol) {
                fetchSheetRecipientsList(state.uploadedFilename, data.selectedEmailCol);
            }
        }
        
        // Restore email subject and body
        if (data.subject) {
            document.getElementById("email-subject").value = data.subject;
        }
        if (data.body) {
            document.getElementById("email-body").value = data.body;
        }
        
        // Re-run live glow preview if active
        const subjectInput = document.getElementById("email-subject");
        if (subjectInput) {
            subjectInput.dispatchEvent(new Event("input"));
        }
    } catch (e) {
        console.error("Error loading state from localStorage:", e);
    }
}

function showCustomConfirm() {
    return new Promise((resolve) => {
        const overlay = document.getElementById("custom-confirm-modal");
        const okBtn = document.getElementById("confirm-ok-btn");
        const cancelBtn = document.getElementById("confirm-cancel-btn");
        
        if (!overlay || !okBtn || !cancelBtn) {
            resolve(confirm("⚠️ FACTORY RESET: Kya aap sach me sara data (SMTP accounts, connection history, campaign logs aur uploads) delete karke app ko completely clean unused banana chahte hain? \n\nNote: Ye action permanent hai aur isse undo nahi kiya ja sakta."));
            return;
        }
        
        // Show modal
        overlay.classList.add("active");
        
        const handleOk = () => {
            cleanup();
            resolve(true);
        };
        
        const handleCancel = () => {
            cleanup();
            resolve(false);
        };
        
        const cleanup = () => {
            overlay.classList.remove("active");
            okBtn.removeEventListener("click", handleOk);
            cancelBtn.removeEventListener("click", handleCancel);
        };
        
        okBtn.addEventListener("click", handleOk);
        cancelBtn.addEventListener("click", handleCancel);
        
        // Close modal when clicking outside the box
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) {
                handleCancel();
            }
        });
    });
}

function initFactoryReset() {
    const resetBtn = document.getElementById("factory-reset-btn");
    if (!resetBtn) return;
    
    resetBtn.addEventListener("click", async () => {
        const check = await showCustomConfirm();
        if (!check) return;
        
        resetBtn.setAttribute("disabled", "true");
        resetBtn.style.opacity = "0.7";
        resetBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Wiping Data...`;
        
        try {
            const res = await fetch("/api/factory-reset", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                }
            });
            const data = await res.json();
            if (data.success) {
                // Clear client-side cache and persistent storage
                localStorage.removeItem("skmass_campaign_state");
                
                showToast("✓ Factory Reset complete! Clean and unused application ready.", "success");
                
                // Refresh after a short delay to load default empty state
                setTimeout(() => {
                    window.location.reload();
                }, 1500);
            } else {
                showToast("⚠️ Reset failed: " + data.error, "error");
                resetBtn.removeAttribute("disabled");
                resetBtn.style.opacity = "1";
                resetBtn.innerHTML = `<i class="fa-solid fa-trash-can-arrow-up"></i> Reset All Data`;
            }
        } catch (err) {
            console.error(err);
            showToast("⚠️ Server connection error during reset.", "error");
            resetBtn.removeAttribute("disabled");
            resetBtn.style.opacity = "1";
            resetBtn.innerHTML = `<i class="fa-solid fa-trash-can-arrow-up"></i> Reset All Data`;
        }
    });
}

function showShutdownConfirm() {
    return new Promise((resolve) => {
        const overlay = document.getElementById("shutdown-confirm-modal");
        const okBtn = document.getElementById("shutdown-ok-btn");
        const cancelBtn = document.getElementById("shutdown-cancel-btn");
        
        if (!overlay || !okBtn || !cancelBtn) {
            resolve(false);
            return;
        }
        
        overlay.classList.add("active");
        
        const handleOk = () => { cleanup(); resolve(true); };
        const handleCancel = () => { cleanup(); resolve(false); };
        
        const cleanup = () => {
            overlay.classList.remove("active");
            okBtn.removeEventListener("click", handleOk);
            cancelBtn.removeEventListener("click", handleCancel);
        };
        
        okBtn.addEventListener("click", handleOk);
        cancelBtn.addEventListener("click", handleCancel);
        
        overlay.addEventListener("click", (e) => {
            if (e.target === overlay) handleCancel();
        });
    });
}

function initShutdown() {
    const shutdownBtn = document.getElementById("shutdown-server-btn");
    if (!shutdownBtn) return;
    
    shutdownBtn.addEventListener("click", async () => {
        const check = await showShutdownConfirm();
        if (!check) return;
        
        shutdownBtn.setAttribute("disabled", "true");
        shutdownBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> Stopping...`;
        
        // Show fullscreen overlay in UI
        const overlay = document.createElement("div");
        overlay.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(10,6,6,0.98);backdrop-filter:blur(12px);display:flex;flex-direction:column;align-items:center;justify-content:center;z-index:100000;font-family:'Outfit',sans-serif;transition:all 0.5s ease;";
        overlay.innerHTML = `
            <i class="fa-solid fa-power-off" style="font-size: 64px; color: #f97316; margin-bottom: 20px; filter: drop-shadow(0 0 15px rgba(249, 115, 22, 0.4));"></i>
            <h2 style="font-size: 24px; font-weight: 700; margin-bottom: 10px; color: #ffffff;">SERVER SHUTDOWN COMPLETE</h2>
            <p style="color: #9ca3af; font-size: 14px;">Background local micro-server has stopped safely. You can now close this tab.</p>
        `;
        document.body.appendChild(overlay);
        
        try {
            await fetch("/api/shutdown", { method: "POST" });
        } catch (err) {
            console.log("Server stopped successfully.");
        }
    });
}


