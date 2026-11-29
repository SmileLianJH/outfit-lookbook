"""从参考 PDF 生成完整的演示图片和 Look 索引。"""

from __future__ import annotations

import json
import math
import re
from pathlib import Path

import pdfplumber
from PIL import Image


ROOT = Path(__file__).resolve().parents[1]
TEMP = Path(r"C:\Users\Administrator\AppData\Local\Temp\pdf-fission-audit")
PDF_PATH = ROOT / "𝗶-𝗻𝗹𝗶𝗳𝗲26秋穿搭手册.pdf"
OUTPUT = ROOT / "public" / "demo" / "generated"
LOOK_OUTPUT = OUTPUT / "looks"
PRODUCT_OUTPUT = ROOT / "public" / "demo"

LOOK_PAGES = [*range(3, 22), *range(28, 51), *range(57, 72), *range(76, 81)]
PRODUCT_PAGES = [22, 23, 24, 25, *range(51, 55), *range(72, 75), 81]
CODE_PATTERN = re.compile(r"^[A-Z]\d{2}[A-Z]{2}\d{4}$")


def source_image(page_number: int) -> Path:
    candidates = [
        TEMP / f"full-look-03-21-{page_number:02d}.png",
        TEMP / f"full-look-28-50-{page_number:02d}.png",
        TEMP / f"full-look-57-71-{page_number:02d}.png",
        TEMP / f"full-look-76-80-{page_number:02d}.png",
        TEMP / f"page{page_number}-hi.png",
        TEMP / f"details-{page_number}.png",
        TEMP / f"details-{page_number}-{page_number}.png",
        TEMP / f"full-product-51-54-{page_number:02d}.png",
        TEMP / f"full-product-72-74-{page_number:02d}.png",
        TEMP / f"full-product-81-{page_number:02d}.png",
    ]
    for candidate in candidates:
        if candidate.exists():
            return candidate
    raise FileNotFoundError(f"找不到第 {page_number} 页的渲染图")


def cluster_codes(codes: list[dict]) -> list[list[dict]]:
    groups: list[list[dict]] = []
    for item in sorted(codes, key=lambda value: (value["x"], value["y"])):
        if not groups or abs(groups[-1][0]["x"] - item["x"]) > 28:
            groups.append([item])
        else:
            groups[-1].append(item)
    return groups


def page_label(page) -> int:
    candidates = [
        word
        for word in page.extract_words()
        if word["top"] < 80 and str(word["text"]).isdigit()
    ]
    return int(candidates[0]["text"]) if candidates else page.page_number


def generate_looks(document) -> list[dict]:
    LOOK_OUTPUT.mkdir(parents=True, exist_ok=True)
    looks: list[dict] = []
    look_index = 1

    for page_number in LOOK_PAGES:
        page = document.pages[page_number - 1]
        image = Image.open(source_image(page_number)).convert("RGB")
        scale_x = image.width / page.width
        scale_y = image.height / page.height
        codes = [
            {"code": word["text"], "x": word["x0"], "y": word["top"]}
            for word in page.extract_words()
            if CODE_PATTERN.fullmatch(str(word["text"]))
        ]
        if not codes:
            continue

        code_groups = cluster_codes(codes)
        photos = [
            entry
            for entry in page.images
            if entry["x1"] - entry["x0"] > 100 and entry["bottom"] - entry["top"] > 100
        ]
        assigned: list[list[dict]] = [[] for _ in code_groups]
        for photo in photos:
            center = (photo["x0"] + photo["x1"]) / 2
            nearest = min(
                range(len(code_groups)),
                key=lambda index: abs(
                    (sum(item["x"] for item in code_groups[index]) / len(code_groups[index]))
                    - center
                ),
            )
            assigned[nearest].append(photo)

        printed_left = page_label(page)
        for group_index, group in enumerate(code_groups):
            group_codes = list(dict.fromkeys(item["code"] for item in group))
            group_images = sorted(assigned[group_index], key=lambda item: (item["top"], item["x0"]))
            if not group_images:
                continue
            group_x = sum(item["x"] for item in group) / len(group)
            image_paths = []
            for image_index, photo in enumerate(group_images):
                crop = image.crop(
                    (
                        round(photo["x0"] * scale_x),
                        round(photo["top"] * scale_y),
                        round(photo["x1"] * scale_x),
                        round(photo["bottom"] * scale_y),
                    )
                )
                target_height = min(960, crop.height)
                crop = crop.resize(
                    (round(crop.width * target_height / crop.height), target_height),
                    Image.LANCZOS,
                )
                filename = f"look-{look_index:03d}-{image_index + 1}.webp"
                crop.save(LOOK_OUTPUT / filename, "WEBP", quality=80, method=6)
                image_paths.append(
                    {
                        "url": f"/demo/generated/looks/{filename}",
                        "pageNumber": printed_left + (1 if group_x > page.width / 2 else 0),
                    }
                )
            looks.append(
                {
                    "id": f"look-{look_index:03d}",
                    "sourceDocumentId": "document-autumn",
                    "collectionName": "新装系列",
                    "imageUrl": image_paths[0]["url"],
                    "images": image_paths,
                    "pageNumber": image_paths[0]["pageNumber"],
                    "productCodes": group_codes,
                }
            )
            look_index += 1
    return looks


def generate_product_images(document) -> dict[str, dict]:
    PRODUCT_OUTPUT.mkdir(parents=True, exist_ok=True)
    products: dict[str, dict] = {}

    for page_number in PRODUCT_PAGES:
        page = document.pages[page_number - 1]
        image = Image.open(source_image(page_number)).convert("RGB")
        scale_x = image.width / page.width
        scale_y = image.height / page.height
        product_images = [
            entry
            for entry in page.images
            if entry["x1"] - entry["x0"] > 80 and entry["bottom"] - entry["top"] > 80
        ]
        swatches = [
            entry
            for entry in page.images
            if 18 < entry["x1"] - entry["x0"] < 40 and 18 < entry["bottom"] - entry["top"] < 40
        ]
        for word in page.extract_words():
            code = str(word["text"])
            if not CODE_PATTERN.fullmatch(code) or code in products:
                continue
            row_images = [entry for entry in product_images if entry["bottom"] < word["top"]]
            if not row_images:
                photo = None
            else:
                photo = min(
                    row_images,
                    key=lambda entry: abs(
                        (entry["x0"] + entry["x1"]) / 2 - (word["x0"] + word["x1"]) / 2
                    )
                    + (word["top"] - entry["bottom"]) * 0.05,
                )
                if word["top"] - photo["bottom"] > 20:
                    photo = None
            if photo is None:
                # 个别商品图使用解码失败的 JPX 流，按目录网格从整页渲染图兜底裁切。
                photo = {
                    "x0": word["x0"] + 2,
                    "x1": word["x0"] + 120,
                    "top": word["top"] - 138,
                    "bottom": word["top"] - 5,
                }
            crop = image.crop(
                (
                    round(photo["x0"] * scale_x),
                    round(photo["top"] * scale_y),
                    round(photo["x1"] * scale_x),
                    round(photo["bottom"] * scale_y),
                )
            )
            crop.save(PRODUCT_OUTPUT / f"{code}.webp", "WEBP", quality=80, method=6)

            nearby_swatches = [
                entry
                for entry in swatches
                if entry["top"] > word["bottom"] and entry["top"] < word["bottom"] + 55
            ]
            saved_swatches = []
            column_swatches = sorted(
                [
                    entry
                    for entry in nearby_swatches
                    if entry["x0"] >= word["x0"] - 5 and entry["x0"] < word["x0"] + 138
                ],
                key=lambda entry: entry["x0"],
            )[:6]
            for swatch_index, swatch in enumerate(column_swatches, start=1):
                swatch_crop = image.crop(
                    (
                        round(swatch["x0"] * scale_x),
                        round(swatch["top"] * scale_y),
                        round(swatch["x1"] * scale_x),
                        round(swatch["bottom"] * scale_y),
                    )
                ).resize((96, 96), Image.LANCZOS)
                swatch_name = f"{code}-swatch-{swatch_index}.webp"
                swatch_crop.save(PRODUCT_OUTPUT / swatch_name, "WEBP", quality=82, method=6)
                saved_swatches.append(f"/demo/{swatch_name}")
            if saved_swatches:
                (PRODUCT_OUTPUT / f"{code}-swatch.webp").write_bytes(
                    (PRODUCT_OUTPUT / f"{code}-swatch-1.webp").read_bytes()
                )
            products[code] = {
                "pageNumber": page_number,
                "imageUrl": f"/demo/{code}.webp",
                "swatchUrl": saved_swatches[0] if saved_swatches else "/demo/swatch-1.webp",
                "swatches": saved_swatches or ["/demo/swatch-1.webp"],
            }
    return products


def main() -> None:
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with pdfplumber.open(PDF_PATH) as document:
        looks = generate_looks(document)
        product_assets = generate_product_images(document)
    (OUTPUT / "looks.json").write_text(
        json.dumps(looks, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    (OUTPUT / "product-assets.json").write_text(
        json.dumps(product_assets, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    print(
        json.dumps(
            {
                "looks": len(looks),
                "linked_codes": len({code for look in looks for code in look["productCodes"]}),
                "product_images": len(product_assets),
            },
            ensure_ascii=False,
        )
    )


if __name__ == "__main__":
    main()
