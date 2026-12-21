import os
import zipfile
import hashlib

WORKSPACE_ROOT = os.path.abspath('/app/applet')
OUTPUT_ZIP = os.path.join(WORKSPACE_ROOT, 'shortlinku-github-sync-final.zip')

EXCLUDE_DIRS = {
    'node_modules',
    'dist',
    '.aistudio',
    '.git',
    '.cache',
    '__pycache__',
}

EXCLUDE_FILES = {
    'shortlinku-github-sync-final.zip',
    '.DS_Store',
    'npm-debug.log',
}

EXCLUDE_EXTENSIONS = (
    '.zip',
    '.tar',
    '.gz',
    '.tgz',
    '.pyc',
)

def should_exclude(rel_path):
    parts = rel_path.split(os.sep)
    for part in parts:
        if part in EXCLUDE_DIRS:
            return True
    filename = parts[-1]
    if filename in EXCLUDE_FILES:
        return True
    if filename.startswith('.env') and filename != '.env.example':
        return True
    for ext in EXCLUDE_EXTENSIONS:
        if filename.endswith(ext):
            return True
    return False

def build_zip():
    print("==================================================")
    print("📦 SHORTLINKU — CLEAN GITHUB SYNC EXPORT CREATION")
    print("==================================================")
    
    if os.path.exists(OUTPUT_ZIP):
        os.remove(OUTPUT_ZIP)

    included_files = []
    total_uncompressed_bytes = 0

    with zipfile.ZipFile(OUTPUT_ZIP, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as zipf:
        for root, dirs, files in os.walk(WORKSPACE_ROOT):
            # Sort for deterministic archiving
            dirs.sort()
            files.sort()
            
            # Prune excluded dirs in-place
            dirs[:] = [d for d in dirs if d not in EXCLUDE_DIRS]

            for file in files:
                full_path = os.path.join(root, file)
                rel_path = os.path.relpath(full_path, WORKSPACE_ROOT)

                if should_exclude(rel_path):
                    continue

                # Add to zip archive with normalized unix path
                arcname = rel_path.replace(os.sep, '/')
                zipf.write(full_path, arcname)
                included_files.append(arcname)
                total_uncompressed_bytes += os.path.getsize(full_path)

    zip_size_bytes = os.path.getsize(OUTPUT_ZIP)

    # Compute SHA-256 Checksum
    sha256 = hashlib.sha256()
    with open(OUTPUT_ZIP, 'rb') as f:
        while chunk := f.read(65536):
            sha256.update(chunk)
    zip_sha256 = sha256.hexdigest()

    # Verify Zip Integrity
    with zipfile.ZipFile(OUTPUT_ZIP, 'r') as zipf:
        corrupt = zipf.testzip()
        if corrupt is not None:
            raise RuntimeError(f"Corrupt file detected in ZIP: {corrupt}")
        zip_file_list = zipf.namelist()

    print(f"\n✅ Clean ZIP Export Created Successfully!")
    print(f"  - File Name        : {os.path.basename(OUTPUT_ZIP)}")
    print(f"  - Storage Path     : {OUTPUT_ZIP}")
    print(f"  - File Size (Bytes): {zip_size_bytes:,} bytes ({zip_size_bytes / (1024 * 1024):.2f} MB)")
    print(f"  - Uncompressed Size: {total_uncompressed_bytes:,} bytes ({total_uncompressed_bytes / (1024 * 1024):.2f} MB)")
    print(f"  - Total Files      : {len(included_files)} files")
    print(f"  - SHA-256 Checksum : {zip_sha256}")
    print(f"  - Integrity Check  : PASSED (0 corrupt blocks)")
    print(f"  - Dependency Check : node_modules, dist, .aistudio, .env excluded completely")
    print("==================================================\n")

if __name__ == '__main__':
    build_zip()
