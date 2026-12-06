#!/usr/bin/env python3
"""Render 1920x1080 tutorial slides for Arceus CRM flow videos (Hinglish)."""
from PIL import Image, ImageDraw, ImageFont
import os

W, H = 1920, 1080
BG = (11, 18, 32); CARD = (17, 28, 48); EM = (52, 211, 153)
TXT = (241, 245, 249); MUT = (148, 163, 184)
FB = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
FR = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
FM = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"

def font(p, s): return ImageFont.truetype(p, s)

def wrap(d, text, f, maxw):
    words = text.split(); lines = []; cur = ""
    for w in words:
        t = (cur + " " + w).strip()
        if d.textlength(t, font=f) <= maxw: cur = t
        else:
            if cur: lines.append(cur)
            cur = w
    if cur: lines.append(cur)
    return lines

def slide(path, kicker, title, bullets, mock_title, mock_rows, footer, pageno, total):
    img = Image.new("RGB", (W, H), BG); d = ImageDraw.Draw(img, "RGBA")
    d.ellipse([W - 700, -350, W + 150, 500], fill=(16, 185, 129, 28))
    d.ellipse([-350, H - 450, 350, H + 250], fill=(59, 130, 246, 20))
    d.text((90, 60), "ARCEUS CRM", font=font(FB, 30), fill=EM)
    bw = d.textlength(kicker, font=font(FB, 26)) + 56
    d.rounded_rectangle([W - 90 - bw, 52, W - 90, 104], radius=26, fill=(16, 185, 129, 40), outline=EM, width=2)
    d.text((W - 90 - bw + 28, 66), kicker, font=font(FB, 26), fill=EM)
    y = 150
    for ln in wrap(d, title, font(FB, 62), W - 180):
        d.text((90, y), ln, font=font(FB, 62), fill=TXT); y += 76
    y += 18
    bf = font(FR, 36)
    for b in bullets:
        lines = wrap(d, b, bf, W - 320)
        d.ellipse([96, y + 14, 112, y + 30], fill=EM)
        for ln in lines:
            d.text((140, y), ln, font=bf, fill=TXT); y += 48
        y += 14
    mh = 64 + len(mock_rows) * 56 + 30
    my = H - mh - 110
    if y + 40 > my: my = y + 40
    d.rounded_rectangle([90, my, W - 90, my + mh], radius=24, fill=CARD, outline=(51, 65, 85), width=2)
    d.text((130, my + 22), mock_title, font=font(FB, 28), fill=EM)
    mf = font(FM, 27); ry = my + 70
    for k, v in mock_rows:
        d.text((130, ry), k, font=mf, fill=MUT)
        d.text((560, ry), v, font=mf, fill=TXT)
        ry += 56
    d.text((90, H - 64), footer, font=font(FR, 24), fill=MUT)
    pg = f"{pageno} / {total}"
    d.text((W - 90 - d.textlength(pg, font=font(FR, 24)), H - 64), pg, font=font(FR, 24), fill=MUT)
    img.save(path); print("saved", path)

V1 = [
 ("VIDEO 1", "WhatsApp Complete Flow",
  ["Login se lekar campaign tak poora flow, step by step",
   "Media add karna, ek-ek ko bhejna, bulk aur campaign",
   "Har step pe exact button aur field ka naam"],
  "Poora Flow", [("Flow", "Login > Connect > Media > Send > Campaign > Track > Reply")]),
 ("STEP 1", "Login Karo",
  ["CRM kholo aur Email + Password daalo",
   "Sign in dabao, galat details pe error dikhega",
   "Pehli baar login ke baad Settings me WhatsApp connect karna padega"],
  "Login Screen", [("Email", "you@arceusindia.com"), ("Password", "********"), ("Button", "Sign in")]),
 ("STEP 2", "WhatsApp Connect Karo",
  ["Settings kholo",
   "WhatsApp gateway (Evolution API) card kholo",
   "API URL, API key aur Instance bharo"],
  "Settings > WhatsApp gateway", [("API URL", "https://your-evolution-api:8080"), ("API key", "Your Evolution API key"), ("Instance", "pulsecrm")]),
 ("STEP 3", "Test + Save Karo",
  ["Test connection dabao",
   "Connected badge aana chahiye",
   "Save gateway dabao, ab WhatsApp ready"],
  "Connection Test", [("Test", "Test connection"), ("Result", "Connected - state: open"), ("Save", "Save gateway")]),
 ("STEP 4", "Media Add Karo",
  ["Upload file se photo, video, audio ya PDF chuno (15 MB tak)",
   "File Media Library me save ho jati hai",
   "Dobara Library se select karo ya direct URL paste karo"],
  "Media Picker", [("Upload", "Upload file"), ("Library", "Library"), ("URL", "https://... media link")]),
 ("STEP 5", "Ek-ek ko WhatsApp Bhejo",
  ["WhatsApp Center me contact ya number select karo",
   "Template chuno: Intro, Follow-up, Catalog share",
   "Media attach karo, AI Draft optional, phir Send"],
  "WhatsApp Center", [("Contact", "Choose a contact"), ("Template", "Intro / Follow-up / Catalog"), ("Send", "Send")]),
 ("STEP 6", "Bulk WhatsApp Bhejo",
  ["Bulk WhatsApp button dabao",
   "Audience status select karo: New, Contacted, Qualified",
   "Message me {{name}} likho, har lead ko naam ke saath jayega"],
  "Bulk WhatsApp", [("Audience", "New / Contacted / Qualified"), ("Message", "Hi {{name}}, sharing our catalog..."), ("Button", "Send to N leads")]),
 ("STEP 7", "Campaign Banao",
  ["Campaigns me New campaign dabao",
   "Channel: WhatsApp, naam do, Audience filter lagao",
   "Message me {{name}} {{company}} {{city}} {{machine}} use karo",
   "Template se message bharo aur media attach karo"],
  "New Campaign", [("Channel", "WhatsApp"), ("Audience", "Status + Source + Tag"), ("Message", "Hi {{name}}, ... {{company}}")]),
 ("STEP 8", "Preview + Start Karo",
  ["Preview dekhkar Start dabao",
   "System ek-ek karke natural delay se bhejta hai",
   "Sirf 9 AM - 9 PM, Do-Not-Contact apne aap skip"],
  "Start Campaign", [("Preview", "Message preview"), ("Start", "Start campaign"), ("Window", "9 AM - 9 PM only")]),
 ("STEP 9", "Track + Control Karo",
  ["Progress bar: kitne bheje, kitne baaki",
   "Pause, Resume, Cancel kabhi bhi",
   "Failed messages ka Retry, har message ka status"],
  "Campaign Tracking", [("Progress", "sent / total"), ("Controls", "Pause / Resume / Cancel / Retry"), ("Status", "Sent / Failed / Skipped / Pending")]),
 ("STEP 10", "Reply Inbox Me",
  ["Customer ka reply Unified Inbox me aata hai",
   "AI Draft se ek click me jawab likho",
   "Auto-reply aur Interested / Opt-out auto-tag"],
  "Unified Inbox", [("Inbox", "All / WhatsApp / Email"), ("AI Draft", "Ek click me jawab"), ("Intent", "Interested / Opt-out")]),
 ("RECAP", "Yaad Rakho",
  ["Login, Connect, Media, Send, Campaign, Track, Reply",
   "Start se pehle khud ko test message bhejo",
   "Timing aur Do-Not-Contact ka hamesha dhyaan rakho"],
  "Recap", [("Flow", "Login > Connect > Media > Send > Campaign > Track > Reply")]),
]

V2 = [
 ("VIDEO 2", "Voice Flow - WhatsApp Voice Note",
  ["Voice note ka proper use, step by step",
   "Upload, attach, send, receive aur reply",
   "OmniVoice style me voice ka sahi flow"],
  "Poora Flow", [("Flow", "Upload > Attach > Send > Suno > Reply")]),
 ("KAB USE KAREIN", "Voice Note Kab Use Karein",
  ["Personal touch chahiye ho toh",
   "Catalog samjhana ya follow-up reminder",
   "Best: 30 se 60 second ka chhota voice note"],
  "Use Cases", [("Use", "Personal touch / Catalog / Follow-up"), ("Length", "30 - 60 second")]),
 ("STEP 1", "Audio Upload Karo",
  ["Upload file se mp3, ogg ya wav chuno (15 MB tak)",
   "Audio Media Library me save ho jata hai",
   "Settings me Auto-outreach media bhi set kar sakte ho"],
  "Media Picker", [("Upload", "Upload file"), ("Format", "mp3 / ogg / wav"), ("Library", "Library se dobara select")]),
 ("STEP 2", "Voice Note Bhejo",
  ["WhatsApp Center me contact select karo",
   "Attach media me audio chun lo",
   "Message likho aur Send dabao"],
  "WhatsApp Center", [("Contact", "Choose a contact"), ("Media", "Audio file"), ("Send", "Send")]),
 ("STEP 3", "Bulk Voice Campaign",
  ["Campaigns me New campaign, Channel WhatsApp",
   "Audio attach karo, {{name}} se personal message",
   "Start karo, har lead ko voice note milega"],
  "New Campaign", [("Channel", "WhatsApp"), ("Media", "Audio attach"), ("Start", "Start campaign")]),
 ("STEP 4", "Voice Note Receive Karo",
  ["Customer ka voice note Inbox me audio bankar aata hai",
   "Play karke suno",
   "AI Draft se reply likhkar bhej do"],
  "Unified Inbox", [("Inbox", "WhatsApp thread"), ("Audio", "Play karke suno"), ("Reply", "AI Draft > Send")]),
 ("STEP 5", "AI Se Message Likhwao",
  ["AI Draft me goal likho: catalog share, meeting confirm",
   "AI natural message bana dega, edit karke bhejo",
   "AI Team: Riya, Arjun, Meera, Dev se chat karo"],
  "AI Draft + AI Team", [("AI Draft", "Goal likho > message ready"), ("AI Team", "Riya / Arjun / Meera / Dev")]),
 ("BEST PRACTICES", "Best Practices",
  ["30-60 second, saaf awaaz, background shor nahi",
   "Hamesha 9 AM - 9 PM ke beech bhejo",
   "Do-Not-Contact ka respect, pehle khud ko test bhejo"],
  "Best Practices", [("Length", "30 - 60 second"), ("Timing", "9 AM - 9 PM"), ("Safety", "Do-Not-Contact skip")]),
 ("RECAP", "Yaad Rakho",
  ["Upload, Attach, Send, Suno, Reply - yahi flow hai",
   "Repo me OmniVoice naam ka alag module nahi hai",
   "Ye voice flow CRM ke WhatsApp audio system pe chalta hai"],
  "Recap", [("Flow", "Upload > Attach > Send > Suno > Reply")]),
]

BASE = "brag-output/video-slides"
for name, data, footer in [("whatsapp", V1, "WhatsApp Complete Flow | Arceus CRM"),
                            ("voice", V2, "Voice Flow | Arceus CRM")]:
    out = os.path.join(BASE, name); os.makedirs(out, exist_ok=True)
    for i, (kicker, title, bullets, mt, rows) in enumerate(data, 1):
        slide(os.path.join(out, f"slide-{i:02d}.png"), kicker, title, bullets, mt, rows,
              footer, i, len(data))
print("DONE")
