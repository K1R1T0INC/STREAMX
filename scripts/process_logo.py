import os
import glob
from PIL import Image, ImageFilter, ImageEnhance, ImageDraw
import rembg
import numpy as np

SRC_PATH = r"C:\Users\ANURAG\.gemini\antigravity\brain\6beca441-d0d0-45f0-862d-9b231122149d\.user_uploaded\media_1795535955625_7b14ef70.jpg"
STREAMX_ROOT = r"C:\Users\ANURAG\.gemini\antigravity\scratch\streamx"
ASSETS_DIR = os.path.join(STREAMX_ROOT, "assets")
RES_DIR = os.path.join(STREAMX_ROOT, "android", "app", "src", "main", "res")

def main():
    print("=" * 60)
    print("StreamX Logo Upscaling & Transparent Asset Generation")
    print("=" * 60)
    
    os.makedirs(ASSETS_DIR, exist_ok=True)
    
    print(f"Loading source logo: {SRC_PATH}")
    src_img = Image.open(SRC_PATH)
    w, h = src_img.size
    print(f"Original source dimensions: {w}x{h}")

    # 1. High-Resolution Emblem Extraction & Upscale
    print("\n[Step 1] Upscaling & removing background from Emblem...")
    # Emblem is in top portion y in [0, 275]
    emblem_raw = src_img.crop((0, 0, w, int(h * 0.69)))
    emblem_up = emblem_raw.resize((emblem_raw.width * 4, emblem_raw.height * 4), Image.Resampling.LANCZOS)
    emblem_up = emblem_up.filter(ImageFilter.UnsharpMask(radius=2, percent=130, threshold=2))
    emblem_nobg = rembg.remove(emblem_up)
    emblem_bbox = emblem_nobg.getbbox()
    emblem_tight = emblem_nobg.crop(emblem_bbox)
    print(f"-> Extracted Emblem dimensions: {emblem_tight.size}")

    # 2. High-Resolution Text Extraction & Upscale
    print("\n[Step 2] Upscaling & removing background from Typography...")
    # Text is in bottom portion y in [260, 395]
    text_raw = src_img.crop((0, int(h * 0.65), w, h))
    text_up = text_raw.resize((text_raw.width * 4, text_raw.height * 4), Image.Resampling.LANCZOS)
    text_up = text_up.filter(ImageFilter.UnsharpMask(radius=2, percent=125, threshold=2))
    text_nobg = rembg.remove(text_up)
    text_bbox = text_nobg.getbbox()
    text_tight = text_nobg.crop(text_bbox)
    print(f"-> Extracted Typography dimensions: {text_tight.size}")

    # Save isolated tight components
    emblem_path = os.path.join(ASSETS_DIR, "logo_emblem.png")
    emblem_tight.save(emblem_path, "PNG")
    text_path = os.path.join(ASSETS_DIR, "logo_text.png")
    text_tight.save(text_path, "PNG")

    # 3. Composite Full Transparent Logo (Emblem + Text)
    print("\n[Step 3] Compositing full transparent Logo...")
    ew, eh = emblem_tight.size
    tw, th = text_tight.size
    
    # Scale text so its width is harmoniously 1.25x the emblem width
    target_tw = int(ew * 1.25)
    target_th = int(th * (target_tw / tw))
    text_scaled = text_tight.resize((target_tw, target_th), Image.Resampling.LANCZOS)
    
    spacing = int(eh * 0.08)
    canvas_w = max(ew, target_tw) + 80
    canvas_h = eh + spacing + target_th + 60
    
    full_logo = Image.new("RGBA", (canvas_w, canvas_h), (0, 0, 0, 0))
    emblem_x = (canvas_w - ew) // 2
    emblem_y = 30
    full_logo.paste(emblem_tight, (emblem_x, emblem_y), emblem_tight)
    
    text_x = (canvas_w - target_tw) // 2
    text_y = emblem_y + eh + spacing
    full_logo.paste(text_scaled, (text_x, text_y), text_scaled)
    
    full_bbox = full_logo.getbbox()
    full_logo_tight = full_logo.crop(full_bbox)
    
    logo_path = os.path.join(ASSETS_DIR, "logo.png")
    full_logo_tight.save(logo_path, "PNG")
    print(f"-> Saved full transparent logo: {logo_path} ({full_logo_tight.size})")

    # 4. Create App Icon (1024x1024 transparent RGBA)
    print("\n[Step 4] Generating 1024x1024 transparent App Icon...")
    icon_size = 1024
    icon_canvas = Image.new("RGBA", (icon_size, icon_size), (0, 0, 0, 0))
    
    # Fit emblem within 80% safe zone (819px)
    max_dim = int(icon_size * 0.82)
    ratio = min(max_dim / ew, max_dim / eh)
    new_w, new_h = int(ew * ratio), int(eh * ratio)
    emblem_icon = emblem_tight.resize((new_w, new_h), Image.Resampling.LANCZOS)
    
    paste_x = (icon_size - new_w) // 2
    paste_y = (icon_size - new_h) // 2
    icon_canvas.paste(emblem_icon, (paste_x, paste_y), emblem_icon)
    
    icon_path = os.path.join(ASSETS_DIR, "icon.png")
    icon_canvas.save(icon_path, "PNG")
    print(f"-> Saved master app icon: {icon_path}")

    # 5. Clean up old .webp files in mipmap folders to prevent AAPT duplicates
    print("\n[Step 5] Cleaning legacy webp assets in android res...")
    for webp_file in glob.glob(os.path.join(RES_DIR, "mipmap-*", "*.webp")):
        try:
            os.remove(webp_file)
            print(f"   Removed: {os.path.basename(webp_file)}")
        except Exception as e:
            print(f"   Failed to remove {webp_file}: {e}")

    # 6. Generate Android Mipmaps
    print("\n[Step 6] Generating Android mipmap densities...")
    mipmap_densities = {
        "mipmap-mdpi": 48,
        "mipmap-hdpi": 72,
        "mipmap-xhdpi": 96,
        "mipmap-xxhdpi": 144,
        "mipmap-xxxhdpi": 192,
    }

    for folder, sz in mipmap_densities.items():
        dest_dir = os.path.join(RES_DIR, folder)
        os.makedirs(dest_dir, exist_ok=True)

        # Standard icon (clean transparent cutout)
        ic_standard = icon_canvas.resize((sz, sz), Image.Resampling.LANCZOS)
        ic_standard.save(os.path.join(dest_dir, "ic_launcher.png"), "PNG")

        # Round icon: circular mask with dark neumorphic background #101115
        round_canvas = Image.new("RGBA", (sz, sz), (0, 0, 0, 0))
        round_mask = Image.new("L", (sz, sz), 0)
        draw = ImageDraw.Draw(round_mask)
        draw.ellipse((0, 0, sz, sz), fill=255)
        
        bg_circle = Image.new("RGBA", (sz, sz), (16, 17, 21, 255))
        round_canvas.paste(bg_circle, (0, 0), round_mask)
        
        # Fit emblem inside circle (74% inner radius)
        inner_sz = int(sz * 0.74)
        inner_emblem = emblem_icon.resize((inner_sz, int(inner_sz * new_h / new_w)), Image.Resampling.LANCZOS)
        ix = (sz - inner_emblem.width) // 2
        iy = (sz - inner_emblem.height) // 2
        round_canvas.paste(inner_emblem, (ix, iy), inner_emblem)
        
        round_canvas.save(os.path.join(dest_dir, "ic_launcher_round.png"), "PNG")
        print(f"   Generated {folder} ({sz}x{sz}): ic_launcher.png, ic_launcher_round.png")

    # 7. Generate Android Splash Screen drawables
    print("\n[Step 7] Generating Android splash screen drawables...")
    drawable_densities = {
        "drawable-mdpi": 128,
        "drawable-hdpi": 192,
        "drawable-xhdpi": 256,
        "drawable-xxhdpi": 384,
        "drawable-xxxhdpi": 512,
    }

    lw, lh = full_logo_tight.size
    for folder, target_w in drawable_densities.items():
        dest_dir = os.path.join(RES_DIR, folder)
        os.makedirs(dest_dir, exist_ok=True)
        target_h = int(lh * (target_w / lw))
        splash_res = full_logo_tight.resize((target_w, target_h), Image.Resampling.LANCZOS)
        splash_res.save(os.path.join(dest_dir, "splashscreen_logo.png"), "PNG")
        print(f"   Generated {folder}: splashscreen_logo.png ({target_w}x{target_h})")

    print("\n" + "=" * 60)
    print("SUCCESS: All upscaled transparent assets and Android icons generated!")
    print("=" * 60)

if __name__ == "__main__":
    main()
