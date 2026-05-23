import os
import sys
import json
import time
import threading
import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from flask import Flask, request, jsonify, render_template, send_from_directory
import pandas as pd
from werkzeug.utils import secure_filename

# PyInstaller compatibility for standalone .exe execution
if getattr(sys, 'frozen', False):
    BASE_DIR = os.path.dirname(sys.executable)
    BUNDLE_DIR = sys._MEIPASS
else:
    BASE_DIR = os.path.abspath(os.path.dirname(__file__))
    BUNDLE_DIR = BASE_DIR

app = Flask(
    __name__,
    template_folder=os.path.join(BUNDLE_DIR, 'templates'),
    static_folder=os.path.join(BUNDLE_DIR, 'static')
)
app.config['UPLOAD_FOLDER'] = os.path.join(BASE_DIR, 'uploads')
os.makedirs(app.config['UPLOAD_FOLDER'], exist_ok=True)

ACCOUNTS_FILE = os.path.join(BASE_DIR, 'accounts.json')
if not os.path.exists(ACCOUNTS_FILE):
    with open(ACCOUNTS_FILE, 'w') as f:
        json.dump([], f)

SENT_HISTORY_FILE = os.path.join(BASE_DIR, 'sent_history.json')

# Global state to keep track of background sending job
sending_state = {
    "status": "idle",       # "idle", "sending", "paused", "completed", "stopped"
    "total_emails": 0,
    "sent_count": 0,
    "success_count": 0,
    "fail_count": 0,
    "current_recipient": "",
    "current_sender": "",
    "logs": [],             # List of logs: {"time": "...", "type": "success/error/info", "message": "..."}
    "should_stop": False
}
# Already defined globally above

def record_successful_send(filename, email):
    try:
        history = {}
        if os.path.exists(SENT_HISTORY_FILE):
            with open(SENT_HISTORY_FILE, 'r') as f:
                history = json.load(f)
        
        if filename not in history:
            history[filename] = []
        
        # Lowercase email to avoid case mismatches
        email_clean = str(email).strip().lower()
        if email_clean not in [x.lower() for x in history[filename]]:
            history[filename].append(email)
            
            with open(SENT_HISTORY_FILE, 'w') as f:
                json.dump(history, f, indent=4)
    except Exception as e:
        print(f"Error saving sent history: {e}")

def get_sent_emails(filename):
    try:
        if os.path.exists(SENT_HISTORY_FILE):
            with open(SENT_HISTORY_FILE, 'r') as f:
                history = json.load(f)
                return history.get(filename, [])
        return []
    except Exception:
        return []

def add_log(log_type, message):
    log_time = time.strftime("%H:%M:%S")
    sending_state["logs"].append({
        "time": log_time,
        "type": log_type,
        "message": message
    })

# Main worker thread for rotating email dispatch
def email_sending_worker(filename, recipients_data, email_col, name_col, subject_tpl, body_tpl, accounts, delay_secs):
    global sending_state
    
    try:
        add_log("info", f"Campaign started. Total recipients: {len(recipients_data)}")
        
        num_accounts = len(accounts)
        if num_accounts == 0:
            sending_state["status"] = "idle"
            add_log("error", "No Gmail accounts configured for sending!")
            return

        # Track how many emails have been sent by each account in this run
        account_sent_counts = {acc["email"]: 0 for acc in accounts}
        account_index = 0
        failed_accounts = set()

        for idx, row in enumerate(recipients_data):
            if sending_state["should_stop"]:
                add_log("info", "Campaign stopped by user.")
                sending_state["status"] = "stopped"
                return
                
            recipient_email = str(row.get(email_col, '')).strip()
            recipient_name = str(row.get(name_col, '')).strip() if pd.notna(row.get(name_col)) else "there"
            
            if not recipient_email or '@' not in recipient_email:
                add_log("error", f"Row {idx+1}: Invalid email address '{recipient_email}', skipping.")
                sending_state["fail_count"] += 1
                sending_state["sent_count"] += 1
                continue

            # Choose sender account using rotation & limits
            # We find the next available account that hasn't hit its limit or failed
            attempts = 0
            current_account = None
            
            while attempts < num_accounts:
                potential_acc = accounts[account_index]
                email_limit = int(potential_acc.get("max_emails", 50))
                current_sent = account_sent_counts[potential_acc["email"]]
                
                # Skip if this account failed previously in this run
                if potential_acc["email"] in failed_accounts:
                    account_index = (account_index + 1) % num_accounts
                    attempts += 1
                    continue
                    
                if current_sent < email_limit:
                    current_account = potential_acc
                    break
                else:
                    add_log("info", f"Account {potential_acc['email']} hit limit ({email_limit} emails). Rotating next.")
                    account_index = (account_index + 1) % num_accounts
                    attempts += 1
                    
            if current_account is None:
                if len(failed_accounts) == num_accounts:
                    add_log("error", "All Gmail accounts failed to connect/authenticate! Stopping campaign. Please check App Passwords.")
                else:
                    add_log("error", "All working Gmail accounts have reached their custom sending limits! Stopping campaign.")
                sending_state["status"] = "completed"
                return
                
            sender_email = current_account["email"]
            sender_password = current_account["password"]
            sender_display_name = current_account.get("sender_name", "")
            
            sending_state["current_recipient"] = recipient_email
            sending_state["current_sender"] = sender_email
            
            # Build Personalized Email Content
            personalized_subject = subject_tpl
            personalized_body = body_tpl
            
            # Replace general "Name" fallback placeholders first (case-insensitive)
            for placeholder in ["{{Name}}", "{Name}", "<Name>", "{{name}}", "{name}", "<name>", "{{NAME}}", "{NAME}", "<NAME>"]:
                personalized_subject = personalized_subject.replace(placeholder, recipient_name)
                personalized_body = personalized_body.replace(placeholder, recipient_name)
                
            # Replace all actual column values dynamically from the worksheet!
            for col_key, col_val in row.items():
                col_key_str = str(col_key)
                col_str = str(col_val).strip() if pd.notna(col_val) else ""
                # Support multiple formats ({{Column}}, {Column}, <Column>) case-insensitively
                for fmt in [
                    f"{{{{{col_key_str}}}}}", f"{{{col_key_str}}}", f"<{col_key_str}>", 
                    f"{{{{{col_key_str.lower()}}}}}", f"{{{col_key_str.lower()}}}", f"<{col_key_str.lower()}>",
                    f"{{{{{col_key_str.upper()}}}}}", f"{{{col_key_str.upper()}}}", f"<{col_key_str.upper()}>"
                ]:
                    personalized_subject = personalized_subject.replace(fmt, col_str)
                    personalized_body = personalized_body.replace(fmt, col_str)
            
            # MIME message setup
            msg = MIMEMultipart()
            if sender_display_name:
                msg["From"] = f'"{sender_display_name}" <{sender_email}>'
            else:
                msg["From"] = sender_email
                
            msg["To"] = recipient_email
            msg["Subject"] = personalized_subject
            msg.attach(MIMEText(personalized_body, "plain"))
            
            # Attempt to connect and send via Gmail SMTP
            success = False
            try:
                # We connect securely using SMTP_SSL on Port 465
                server = smtplib.SMTP_SSL("smtp.gmail.com", 465, timeout=15)
                server.login(sender_email, sender_password)
                server.send_message(msg)
                server.quit()
                
                success = True
                sending_state["success_count"] += 1
                account_sent_counts[sender_email] += 1
                add_log("success", f"Sent to {recipient_email} from {sender_email} (as '{sender_display_name or sender_email}')")
                record_successful_send(filename, recipient_email)
            except Exception as e:
                sending_state["fail_count"] += 1
                err_msg = str(e)
                add_log("error", f"Failed to send to {recipient_email} via {sender_email}: {err_msg}")
                # If login failed, mark this account as failed so we skip it for subsequent emails
                if "login" in err_msg.lower() or "auth" in err_msg.lower() or "password" in err_msg.lower() or "accepted" in err_msg.lower():
                    failed_accounts.add(sender_email)
                    add_log("error", f"Gmail Account {sender_email} disabled for this campaign due to Authentication Failure. Please verify App Password!")
                
            sending_state["sent_count"] += 1
            
            # Rotate account for the NEXT recipient (Round-Robin)
            account_index = (account_index + 1) % num_accounts
            
            # Apply delay between emails if not the last email
            if idx < len(recipients_data) - 1:
                time.sleep(delay_secs)

        sending_state["status"] = "completed"
        add_log("info", "Campaign finished sending successfully!")
    except Exception as e:
        sending_state["status"] = "completed"
        add_log("error", f"Critical background campaign error: {str(e)}")

# Routes
@app.route('/')
def home():
    return render_template('index.html')

@app.route('/api/accounts', methods=['GET'])
def get_accounts():
    try:
        with open(ACCOUNTS_FILE, 'r') as f:
            accounts = json.load(f)
        return jsonify(accounts)
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/accounts', methods=['POST'])
def save_account():
    try:
        data = request.json
        email = data.get("email", "").strip()
        password = data.get("password", "").strip()
        sender_name = data.get("sender_name", "").strip()
        max_emails = int(data.get("max_emails", 50))
        
        if not email or not password:
            return jsonify({"error": "Email and Password are required!"}), 400
            
        with open(ACCOUNTS_FILE, 'r') as f:
            accounts = json.load(f)
            
        # Check if already exists and update, or append
        existing = next((acc for acc in accounts if acc["email"] == email), None)
        if existing:
            existing["password"] = password
            existing["sender_name"] = sender_name
            existing["max_emails"] = max_emails
        else:
            accounts.append({
                "email": email,
                "password": password,
                "sender_name": sender_name,
                "max_emails": max_emails
            })
            
        with open(ACCOUNTS_FILE, 'w') as f:
            json.dump(accounts, f, indent=4)
            
        return jsonify({"success": True, "message": "Account saved successfully!"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/accounts/delete', methods=['POST'])
def delete_account():
    try:
        data = request.json
        email = data.get("email", "").strip()
        
        with open(ACCOUNTS_FILE, 'r') as f:
            accounts = json.load(f)
            
        accounts = [acc for acc in accounts if acc["email"] != email]
        
        with open(ACCOUNTS_FILE, 'w') as f:
            json.dump(accounts, f, indent=4)
            
        return jsonify({"success": True, "message": "Account deleted successfully!"})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


SHEETS_FILE = os.path.join(BASE_DIR, 'connected_sheets.json')

def save_to_sheets_history(filename, display_name, sheet_type, url="", total_rows=0, columns=[]):
    try:
        sheets = []
        if os.path.exists(SHEETS_FILE):
            with open(SHEETS_FILE, 'r') as f:
                sheets = json.load(f)
        
        # Remove any existing sheet entry with the same filename or url to prevent duplicates
        sheets = [s for s in sheets if s.get("filename") != filename and (not url or s.get("url") != url)]
        
        sheets.insert(0, {
            "filename": filename,
            "display_name": display_name,
            "type": sheet_type,
            "url": url,
            "total_rows": total_rows,
            "columns": columns,
            "timestamp": int(time.time())
        })
        
        sheets = sheets[:15] # Keep last 15 sheets
        
        with open(SHEETS_FILE, 'w') as f:
            json.dump(sheets, f, indent=4)
    except Exception as e:
        print(f"Error saving sheet history: {e}")

@app.route('/api/sheets', methods=['GET'])
def get_sheets_history():
    try:
        if os.path.exists(SHEETS_FILE):
            with open(SHEETS_FILE, 'r') as f:
                sheets = json.load(f)
            # Inject sent_count dynamically
            for s in sheets:
                s["sent_count"] = len(get_sent_emails(s.get("filename")))
            return jsonify(sheets)
        return jsonify([])
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/sheets/delete', methods=['POST'])
def delete_sheet_from_history():
    try:
        data = request.json
        filename = data.get("filename", "").strip()
        if os.path.exists(SHEETS_FILE):
            with open(SHEETS_FILE, 'r') as f:
                sheets = json.load(f)
            sheets = [s for s in sheets if s.get("filename") != filename]
            with open(SHEETS_FILE, 'w') as f:
                json.dump(sheets, f, indent=4)
        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

@app.route('/api/sent-emails', methods=['GET'])
def get_sent_emails_list():
    """Return the list of emails already sent for a given sheet filename."""
    try:
        filename = request.args.get("filename", "").strip()
        if not filename:
            return jsonify({"error": "filename is required"}), 400
        emails = get_sent_emails(filename)
        return jsonify({"emails": emails, "count": len(emails)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/api/sheet-recipients', methods=['GET'])
def get_sheet_recipients():
    """Return all recipient emails for a given sheet filename and email column."""
    try:
        filename = request.args.get("filename", "").strip()
        email_col = request.args.get("email_column", "").strip()
        if not filename or not email_col:
            return jsonify({"error": "filename and email_column are required"}), 400
            
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
        if not os.path.exists(filepath):
            return jsonify({"error": "Worksheet file not found on server!"}), 400
            
        if filename.endswith('.csv'):
            df = pd.read_csv(filepath)
        else:
            df = pd.read_excel(filepath)
            
        if email_col not in df.columns:
            return jsonify({"error": f"Email column '{email_col}' not found in sheet!"}), 400
            
        # Get all clean email strings
        emails = df[email_col].dropna().astype(str).str.strip().tolist()
        return jsonify({"emails": emails, "count": len(emails)})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/api/factory-reset', methods=['POST'])
def factory_reset():
    """Reset all data on the server, restoring the app to an unused fresh state."""
    try:
        # 1. Reset connected_sheets.json to empty list
        with open(SHEETS_FILE, 'w') as f:
            json.dump([], f, indent=4)

        # 2. Reset accounts.json to empty list
        with open(ACCOUNTS_FILE, 'w') as f:
            json.dump([], f, indent=4)

        # 3. Reset sent_history.json to empty dict
        with open(SENT_HISTORY_FILE, 'w') as f:
            json.dump({}, f, indent=4)

        # 4. Clean all files in the uploads folder
        if os.path.exists(app.config['UPLOAD_FOLDER']):
            for filename in os.listdir(app.config['UPLOAD_FOLDER']):
                file_path = os.path.join(app.config['UPLOAD_FOLDER'], filename)
                try:
                    if os.path.isfile(file_path):
                        os.unlink(file_path)
                except Exception as e:
                    print(f"Error deleting uploaded file {file_path}: {e}")

        # 5. Reset global active campaign status if active
        global sending_state
        sending_state = {
            "status": "idle",
            "total_emails": 0,
            "sent_count": 0,
            "success_count": 0,
            "fail_count": 0,
            "logs": [],
            "should_stop": False
        }

        return jsonify({"success": True})
    except Exception as e:
        return jsonify({"error": str(e)}), 500


@app.route('/api/connect-gsheet', methods=['POST'])
def connect_gsheet():
    import re
    try:
        data = request.json
        url = data.get("url", "").strip()
        
        if not url:
            return jsonify({"error": "Google Sheet URL is required!"}), 400
            
        # Extract spreadsheet ID using Regex
        match = re.search(r'/d/([a-zA-Z0-9-_]+)', url)
        if not match:
            return jsonify({"error": "Invalid Google Sheet URL format! Please paste a valid sharing link."}), 400
            
        spreadsheet_id = match.group(1)
        export_url = f"https://docs.google.com/spreadsheets/d/{spreadsheet_id}/export?format=xlsx"
        
        # Read the Google Sheet directly from URL using pandas
        # This will fetch the sheet data over the internet instantly
        df = pd.read_excel(export_url)
        
        # Save Excel sheet locally in uploads directory so campaign dispatcher can fetch it
        filename = f"gsheet_{int(time.time())}.xlsx"
        filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
        df.to_excel(filepath, index=False)
        
        columns = df.columns.tolist()
        total_rows = len(df)
        
        # Save to sheets history for persistence and quick selection
        save_to_sheets_history(
            filename=filename,
            display_name="Connected Google Sheet",
            sheet_type="gsheet",
            url=url,
            total_rows=total_rows,
            columns=columns
        )
        
        return jsonify({
            "success": True,
            "filename": filename,
            "columns": columns,
            "total_rows": total_rows,
            "sent_count": len(get_sent_emails(filename))
        })
    except Exception as e:
        return jsonify({"error": f"Could not sync Google Sheet. Please verify that 'Anyone with the link can view' is enabled in Share settings! (Details: {str(e)})"}), 500

# Endpoint to upload and parse Worksheet
@app.route('/api/upload', methods=['POST'])
def upload_file():
    if 'file' not in request.files:
        return jsonify({"error": "No file uploaded!"}), 400
        
    file = request.files['file']
    if file.filename == '':
        return jsonify({"error": "No file selected!"}), 400
        
    filename = secure_filename(file.filename)
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    file.save(filepath)
    
    try:
        # Determine file extension and parse columns
        if filename.endswith('.csv'):
            df = pd.read_csv(filepath)
        elif filename.endswith(('.xlsx', '.xls')):
            df = pd.read_excel(filepath)
        else:
            return jsonify({"error": "Unsupported file format! Please upload CSV or Excel."}), 400
            
        columns = df.columns.tolist()
        total_rows = len(df)
        
        # Save to sheets history for persistence and quick selection
        save_to_sheets_history(
            filename=filename,
            display_name=filename,
            sheet_type="local",
            url="",
            total_rows=total_rows,
            columns=columns
        )
        
        return jsonify({
            "success": True,
            "filename": filename,
            "columns": columns,
            "total_rows": total_rows,
            "sent_count": len(get_sent_emails(filename))
        })
    except Exception as e:
        return jsonify({"error": f"Failed to parse worksheet: {str(e)}"}), 500

# Endpoint to trigger the rotating campaign
@app.route('/api/send', methods=['POST'])
def start_campaign():
    global sending_state
    if sending_state["status"] == "sending":
        return jsonify({"error": "A campaign is already running!"}), 400
        
    data = request.json
    filename = data.get("filename")
    email_col = data.get("email_column")
    name_col = data.get("name_column")
    subject_tpl = data.get("subject", "")
    body_tpl = data.get("body", "")
    delay = int(data.get("delay", 5))
    
    if not filename or not email_col or not name_col:
        return jsonify({"error": "Missing spreadsheet mapping configuration!"}), 400
        
    filepath = os.path.join(app.config['UPLOAD_FOLDER'], filename)
    if not os.path.exists(filepath):
        return jsonify({"error": "Worksheet file not found on server!"}), 400
        
    # Read sheet data
    try:
        if filename.endswith('.csv'):
            df = pd.read_csv(filepath)
        else:
            df = pd.read_excel(filepath)
            
        # Convert rows into a dictionary list
        recipients_data = df.to_dict(orient='records')
    except Exception as e:
        return jsonify({"error": f"Failed to read data: {str(e)}"}), 500
        
    # Get SMTP Accounts
    try:
        with open(ACCOUNTS_FILE, 'r') as f:
            accounts = json.load(f)
    except Exception:
        accounts = []
        
    if not accounts:
        return jsonify({"error": "Please add at least one Gmail account first!"}), 400

    exclude_already_sent = data.get("exclude_already_sent", False)
    if exclude_already_sent:
        already_sent = get_sent_emails(filename)
        if already_sent:
            already_sent_set = {email.lower().strip() for email in already_sent}
            filtered_recipients = []
            for row in recipients_data:
                r_email = str(row.get(email_col, '')).strip().lower()
                if r_email not in already_sent_set:
                    filtered_recipients.append(row)
            recipients_data = filtered_recipients
            add_log("info", f"Filtering enabled: Excluded {len(already_sent_set)} previously emailed contacts. Remainder: {len(recipients_data)}")

    # Parse and apply custom campaign sending limit (e.g. first N leads)
    limit = data.get("limit")
    if limit is not None:
        try:
            limit = int(limit)
            if limit > 0:
                recipients_data = recipients_data[:limit]
        except ValueError:
            pass
        
    # Synchronously initialize sending state before spawning the thread to prevent timing/polling race conditions on the frontend
    sending_state["status"] = "sending"
    sending_state["total_emails"] = len(recipients_data)
    sending_state["sent_count"] = 0
    sending_state["success_count"] = 0
    sending_state["fail_count"] = 0
    sending_state["current_recipient"] = ""
    sending_state["current_sender"] = ""
    sending_state["should_stop"] = False
    sending_state["logs"] = []

    # Start worker in background thread so Flask API remains unblocked
    thread = threading.Thread(
        target=email_sending_worker,
        args=(filename, recipients_data, email_col, name_col, subject_tpl, body_tpl, accounts, delay)
    )
    thread.daemon = True
    thread.start()
    
    return jsonify({"success": True, "message": "Campaign launched successfully!"})

# Endpoint to stop the running campaign
@app.route('/api/stop', methods=['POST'])
def stop_campaign():
    global sending_state
    if sending_state["status"] == "sending":
        sending_state["should_stop"] = True
        return jsonify({"success": True, "message": "Stopping campaign..."})
    return jsonify({"error": "No campaign is currently running."}), 400

# Endpoint to fetch live status and logs
@app.route('/api/status', methods=['GET'])
def get_status():
    return jsonify(sending_state)

# Endpoint to programmatically shutdown the background server
@app.route('/api/shutdown', methods=['POST'])
def shutdown_server():
    try:
        def kill_server():
            time.sleep(1.0)
            os.kill(os.getpid(), signal.SIGINT)
        
        import signal
        threading.Thread(target=kill_server, daemon=True).start()
        return jsonify({"success": True, "message": "Server shutting down..."})
    except Exception as e:
        return jsonify({"error": str(e)}), 500

import webbrowser
import urllib.request

def open_browser():
    """Wait for Flask to bind, then securely open the browser using multiple robust fallbacks."""
    time.sleep(1.2)
    url = "http://127.0.0.1:5000"
    try:
        # Fallback 1: Standard Python webbrowser module
        if webbrowser.open(url):
            return
    except Exception:
        pass
        
    try:
        # Fallback 2: Windows native command shell 'start'
        if sys.platform == 'win32':
            os.system(f'start {url}')
            return
    except Exception:
        pass

    try:
        # Fallback 3: Subprocess open
        import subprocess
        if sys.platform == 'win32':
            subprocess.Popen(f'start {url}', shell=True)
        elif sys.platform == 'darwin':
            subprocess.Popen(["open", url])
        else:
            subprocess.Popen(["xdg-open", url])
    except Exception:
        pass

if __name__ == '__main__':
    # Auto-open browser in both standalone executable and dev modes to ensure absolute ease of use
    is_frozen = getattr(sys, 'frozen', False)
    threading.Thread(target=open_browser, daemon=True).start()
    
    if is_frozen:
        app.run(host='127.0.0.1', port=5000, debug=False)
    else:
        app.run(host='127.0.0.1', port=5000, debug=False) # Keep debug=False locally to avoid dual-threading in port bindings

