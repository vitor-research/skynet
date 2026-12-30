import os

# Create directories
os.makedirs('jarvis-teste/css', exist_ok=True)
os.makedirs('jarvis-teste/js', exist_ok=True)

# Define file contents
files = {
    "jarvis-teste/index.html": "<!DOCTYPE html><html><head><link rel='stylesheet' href='css/style.css'></head><body><h1>TaskMaster - Home</h1><script src='js/main.js'></script></body></html>",
    "jarvis-teste/about.html": "<!DOCTYPE html><html><head><link rel='stylesheet' href='css/style.css'></head><body><h1>About Us</h1></body></html>",
    "jarvis-teste/contact.html": "<!DOCTYPE html><html><head><link rel='stylesheet' href='css/style.css'></head><body><h1>Contact</h1></body></html>",
    "jarvis-teste/services.html": "<!DOCTYPE html><html><head><link rel='stylesheet' href='css/style.css'></head><body><h1>Services</h1></body></html>",
    "jarvis-teste/gallery.html": "<!DOCTYPE html><html><head><link rel='stylesheet' href='css/style.css'></head><body><h1>Gallery</h1></body></html>",
    "jarvis-teste/team.html": "<!DOCTYPE html><html><head><link rel='stylesheet' href='css/style.css'></head><body><h1>Our Team</h1></body></html>",
    "jarvis-teste/css/style.css": "body { font-family: Arial, sans-serif; background-color: #f4f4f4; }",
    "jarvis-teste/css/responsive.css": "@media (max-width: 600px) { body { font-size: 14px; } }",
    "jarvis-teste/js/main.js": "console.log('Main loaded');",
    "jarvis-teste/js/tasks.js": "console.log('Tasks loaded');"
}

# Write files
for path, content in files.items():
    with open(path, 'w') as f:
        f.write(content)
