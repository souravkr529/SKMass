import os
from bs4 import BeautifulSoup

html_path = os.path.join("templates", "index.html")
with open(html_path, "r", encoding="utf-8") as f:
    content = f.read()

# Check for unclosed divs or syntax issues
soup = BeautifulSoup(content, "html.parser")
print("Parsed HTML successfully using BeautifulSoup.")

# Count divs
divs = soup.find_all("div")
print(f"Total divs count: {len(divs)}")

# Check if campaign-progress-view is present and inside tab-campaign
campaign_panel = soup.find(id="tab-campaign")
if campaign_panel:
    print("Found tab-campaign section.")
    progress_view = campaign_panel.find(id="campaign-progress-view")
    if progress_view:
        print("Found campaign-progress-view inside tab-campaign.")
        ready_view = campaign_panel.find(id="campaign-ready-view")
        if ready_view:
            print("Found campaign-ready-view inside tab-campaign.")
        else:
            print("WARNING: campaign-ready-view NOT found inside tab-campaign!")
    else:
        print("WARNING: campaign-progress-view NOT found inside tab-campaign!")
else:
    print("WARNING: tab-campaign section NOT found!")
