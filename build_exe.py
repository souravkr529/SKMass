import os
import sys
import subprocess

def run_command(command, error_msg):
    print(f"Executing: {' '.join(command)}")
    res = subprocess.run(command, capture_output=False)
    if res.returncode != 0:
        print(f"\nWARNING/ERROR: {error_msg}")
        sys.exit(1)

def main():
    print("=" * 60)
    print("      SK-MASS LOCAL - STANDALONE COMPILER (PYINSTALLER)")
    print("=" * 60)
    
    print("\n[Step 1] Checking required build environment...")
    
    # Check if pandas and Flask are working
    try:
        import flask
        print("- Flask is available.")
    except ImportError:
        print("- Flask is missing. Installing Flask...")
        subprocess.run([sys.executable, "-m", "pip", "install", "Flask"])

    try:
        import pandas
        print("- pandas is available.")
    except ImportError:
        print("- pandas is missing. Installing pandas...")
        subprocess.run([sys.executable, "-m", "pip", "install", "pandas"])

    try:
        import openpyxl
        print("- openpyxl is available.")
    except ImportError:
        print("- openpyxl is missing. Installing openpyxl...")
        subprocess.run([sys.executable, "-m", "pip", "install", "openpyxl"])

    # Check if PyInstaller is available
    pyinstaller_installed = False
    try:
        import PyInstaller
        pyinstaller_installed = True
        print("- PyInstaller is available.")
    except ImportError:
        print("- PyInstaller is missing. Installing PyInstaller...")
        res = subprocess.run([sys.executable, "-m", "pip", "install", "pyinstaller"])
        if res.returncode == 0:
            pyinstaller_installed = True

    if not pyinstaller_installed:
        print("\n⚠️ ERROR: Could not import or install PyInstaller.")
        sys.exit(1)

    print("\n[Step 2] Cleaning up previous build artifacts...")
    # Clean previous build directories if any
    for folder in ["build", "dist"]:
        if os.path.exists(folder):
            import shutil
            try:
                shutil.rmtree(folder)
                print(f"- Cleaned '{folder}/' directory.")
            except Exception as e:
                print(f"- Warning: Could not clean folder {folder}: {e}")
                
    if os.path.exists("SKMass.spec"):
        try:
            os.remove("SKMass.spec")
            print("- Cleaned 'SKMass.spec' specfile.")
        except Exception as e:
            pass

    print("\n[Step 3] Compiling application to a single standalone .exe...")
    # Check if a custom icon exists
    icon_file = "app_icon.ico"
    icon_args = []
    if os.path.exists(icon_file):
        icon_args = ["--icon", icon_file]
        print(f"- Custom icon '{icon_file}' detected! Using it for compilation.")
    else:
        print("- No custom 'app_icon.ico' detected. Using default PyInstaller icon.")

    # Build command running PyInstaller as a python module to guarantee system resolution
    pyinstaller_cmd = [
        sys.executable,
        "-m",
        "PyInstaller",
        "--onefile",
        "--noconsole",
        "--add-data", "templates;templates",
        "--add-data", "static;static",
        "--name", "SKMass"
    ] + icon_args + ["app.py"]
    
    run_command(pyinstaller_cmd, "PyInstaller compilation failed.")
    
    print("\n" + "=" * 60)
    print("SUCCESS: STANDALONE EXECUTABLE BUILT SUCCESSFULLY!")
    print("=" * 60)
    print("\n-> Aapka compiled file is folder me save kiya gaya hai:")
    print(f"   {os.path.join(os.getcwd(), 'dist', 'SKMass.exe')}")
    print("\n[GUIDE] KAISE SHARE KAREIN (How to share with others):")
    print("1. 'dist' folder ke andar se 'SKMass.exe' file ko copy karein.")
    print("2. Is single .exe file ko apne friend/client ko email, drive ya pendrive se bhej de.")
    print("3. Unke computer par Python ya node/npm ki koi jarurat nahi hai!")
    print("4. Wo jaise hi 'SKMass.exe' par double-click karenge:")
    print("   - Ek local Flask micro-server automatic run ho jayega.")
    print("   - Unka default web browser open hokar automatic page open kar dega.")
    print("   - Unke accounts.json, history, uploads files usi folder me dynamically save honge jaha .exe rakhi hai (full portable app)!")
    print("=" * 60)

if __name__ == '__main__':
    main()
