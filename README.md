<div align="center">

# 🚀 SKMass: The Ultimate Free, Privacy-First, Multi-Gmail Rotating Mail Merge & Cold Outreach Engine

[![Open Source](https://img.shields.io/badge/Open%20Source-%E2%9D%A4-red.svg)](https://github.com/souravkr529/SKMass)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Python Version](https://img.shields.io/badge/Python-3.8%2B-blue.svg)](https://python.org)
[![Platform](https://img.shields.io/badge/Platform-Windows%20%7C%20macOS%20%7C%20Linux-green.svg)](https://github.com/souravkr529/SKMass)

---

**SKMass** is a premium, lightweight, and 100% free local desktop application designed as a **privacy-first alternative to premium SaaS mail merge utilities like GMass, YAMM, and Woodpecker**.

Instead of paying expensive subscription fees or risking your lead databases on third-party cloud servers, SKMass runs entirely on your local machine. It connects directly to the Gmail SMTP server, utilizing a smart **Round-Robin Multi-Gmail Rotation Engine** that automatically cycles between multiple accounts to scale your outreach, balance the sending load, and maximize email deliverability without triggering spam filters.

---

### 📥 Standalone Windows Installation (No Python Needed!)

[![Download Windows EXE](https://img.shields.io/badge/Download-SKMass%20for%20Windows%20(.exe)-blueviolet?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/souravkr529/SKMass/releases/download/v1.0.0/SKMass.exe)

> [!NOTE]  
> **Windows SmartScreen Alert Bypass:** Since `SKMass.exe` is a newly compiled open-source desktop application without a paid corporate signature certificate, Windows Defender might flag it as "not commonly downloaded". Rest assured, it is 100% safe and local:
> 1. **In Browser (Edge/Chrome):** Click the three dots next to the download, choose **Keep** -> **Keep anyway** (as shown in the dropdown options).
> 2. **When Opening (.exe):** Click on **"More Info"** in the blue Windows pop-up, then click the **"Run anyway"** button. The server will launch offline instantly!

---

</div>

## 🌟 Why SKMass? (The GMass Alternative)

SaaS tools like GMass charge heavy monthly subscriptions and place strict limits on email volumes. Moreover, uploading confidential contacts and Gmail access tokens to third-party databases is a major security risk. **SKMass solves this permanently:**

| Feature | SaaS Mail Merges (GMass / YAMM) | SKMass (Free & Local) |
| :--- | :--- | :--- |
| **Pricing** | $20 - $50+ / month per user | **100% Free Forever** |
| **Data Privacy** | Contacts uploaded to third-party clouds | **100% Local.** Stored on your machine only |
| **Account Rotation** | Limited / Hard to configure | **Automatic Round-Robin** rotating sender accounts |
| **Daily Volume** | Restricted by subscription tier | Bounded only by Gmail's standard SMTP limit |
| **Custom Delay** | Often restricted | **Fully configurable (2s to 300s)** to mimic human speed |
| **Portability** | Requires web extensions & constant logins | **Single-click `.exe` standalone app** (Zero Python needed) |

---

## ✨ Features

- 🔄 **Smart Round-Robin Rotation:** Dynamically cycle through multiple sender Gmail accounts after each email is sent to avoid warm-up limits and spam filters.
- ⚡ **Personalization Engine & Live Glow Preview:** Write customized subjects and bodies using placeholder tokens (e.g., `{{Name}}`, `{{Company}}`, `<City>`). Watch fields replace and glow in real-time on a sleek visual preview card.
- 📂 **Flexible Database Connectors:**
  - **Local Files:** Drag-and-drop offline Excel (.xlsx, .xls) and CSV spreadsheets directly.
  - **Google Sheets Sync:** Paste a sharing link, and the app instantly pulls live rows over HTTPS (requires *"Anyone with the link can view"*).
- 🕒 **Safety Throttling (Dynamic Delay):** Add configurable delays (e.g., 5-15s) between sends to simulate natural human activity.
- 🛡️ **Sent History & Deduplication Filter:** The app automatically registers successful sends. When reconnecting a spreadsheet, you can toggle a filter to exclude already-emailed leads so you never double-mail contacts.
- 📊 **Rotational Capacity & Pipeline Flowchart:** Interactive capacity charts calculate your daily maximum sending capability, alongside a live, responsive layout showing the flow of your active campaign pipeline.
- 🔌 **Built-in Shutdown & Wiping:** Shutdown the background micro-server or execute a **Factory Reset** (wiping all local histories, spreadsheets, and credential files) securely with a single click.
- 📦 **Zero-Setup Client Compilation:** Comes with a custom compiler script (`build_exe.py`) that packages the entire application into a single standalone `.exe` file. Share it with anyone—they don't even need Python!

---

## 📐 System Architecture & Data Flow

SKMass utilizes a hybrid local-server architecture. When launched, it spins up a secure local Flask micro-server that serves a state-of-the-art **Glassmorphic desktop dashboard**, keeping all operations offline and blazing fast.

### High-Level Sending Pipeline

```mermaid
graph TD
    A[Worksheet Source: CSV/Excel or Google Sheet] --> B{Exclude Already Sent?}
    B -- Yes --> C[Filter sent_history.json Database]
    B -- No --> D[Keep All Contacts]
    C --> E[Load Filtered Contacts Queue]
    D --> E
    E --> F[SKMass Rotation Engine]
    G[(accounts.json SMTP Accounts)] --> F
    F --> H{Daily Limit Reached / Connection Fail?}
    H -- Yes --> I[Auto-Rotate to Next Gmail Account]
    H -- No --> J[SMTP Secure Port 465 SSL Connection]
    I --> J
    J --> K[Personalize placeholders: name, company, city, etc.]
    K --> L[Transmit Email to Recipient]
    L --> M[Write to sent_history.json & Trigger Delay Throttling]
    M --> N[Loop to Next Lead]
```

### Technical Specs
- **Backend:** Python 3, Flask, Pandas, Openpyxl, standard libraries (`smtplib`, `threading`, `webbrowser`).
- **Frontend:** Responsive HTML5, Custom HSL Vanilla CSS (Elegant Glassmorphism style, Dark Mode optimized), and modular ES6 JavaScript.
- **Multithreading Engine:** The Flask backend spawns a dedicated daemon thread (`email_sending_worker`) that manages the SMTP queue sequentially. This prevents the Flask thread from locking up, enabling real-time logs and live campaign statistics on the dashboard.

---

## 🛡️ Security & Privacy-First Policy

Aligned with industry safety practices (inspired by OWASP Top 10, NIST principles, and privacy-by-design standards):
1. **No External APIs/Cloud Tracking:** SKMass never records, uploads, or tracks your emails, logs, or campaigns to an external cloud database.
2. **Local Credential Storage:** SMTP passwords and accounts are stored securely in `accounts.json` on **your local hard drive only**.
3. **Encrypted SMTP Pipeline:** All network communication with Gmail is encrypted end-to-end using strict secure SSL protocols (`smtplib.SMTP_SSL` on Port 465).
4. **Wipe on Demand:** The "Factory Reset" mechanism permanently overwrites local cache files, uploads, and keys with blank byte streams, leaving no residual metadata behind.

---

## 🚀 Quick Start for Developers

To run SKMass locally in development mode:

### 1. Prerequisites
Make sure you have **Python 3.8+** installed on your system.

### 2. Clone and Setup
```bash
# Clone the repository
git clone https://github.com/souravkr529/SKMass.git
cd SKMass

# Create and activate a virtual environment
python -m venv venv
# On Windows:
venv\Scripts\activate
# On macOS/Linux:
source venv/bin/activate

# Install required dependencies
pip install -r requirements.txt
```

### 3. Run the Development Server
```bash
python app.py
```
Open your browser and navigate to `http://127.0.0.1:5000` to start sending campaigns.

---

## 📦 Compiling to Standalone `.exe` (For Non-Python Users)

If you want to package SKMass into a single executable that runs instantly on any Windows laptop without needing Python, pip, or Node.js:

1. Open your terminal in the project directory.
2. Run the custom compiler script:
   ```bash
   python build_exe.py
   ```
3. The script will automatically check, download dependencies (like `pyinstaller`), clean past builds, and compile your app.
4. Once completed, your custom-packaged app is ready inside the `dist/` directory as **`SKMass.exe`**.

**How to Share:** Simply send the `SKMass.exe` file to your team members or clients. They can double-click it, a background server will spin up, and it will automatically open the browser dashboard for them!

---

## 🔑 Setting up Gmail App Passwords

To enable automated bulk sending through Google SMTP, standard Gmail passwords cannot be used directly due to Google's OAuth requirements. You must generate a secure **App Password**:

1. Go to your **[Google Account Security Dashboard](https://myaccount.google.com/security)**.
2. Ensure that **2-Step Verification** is turned **ON** (this is a mandatory prerequisite from Google).
3. Search for or select **App Passwords** (usually at the bottom of the "How you sign in to Google" section).
4. Enter a custom name for your app (e.g. `SKMass Local`).
5. Click **Create**. Google will display a unique **16-character password** (e.g., `abcd efgh ijkl mnop`).
6. Copy this 16-character password and paste it into the **App Password** input on the SKMass accounts tab. 

---

## 🤝 Contribution & License

Contributions are welcome! Please feel free to open issues, submit pull requests, or recommend features to make SKMass the ultimate open-source alternative for cold email outreach.

Distributed under the **MIT License**. See `LICENSE` for more information.

---

*Made with ❤️ by [souravkr529](https://github.com/souravkr529), the hero who built the ultimate local bulk mailer for you, so you never have to pay for expensive services like GMass, YAMM, and Woodpecker!*



