import os
from pathlib import Path

import fitz
import tiktoken
from docling.document_converter import DocumentConverter


# ============================================================
# 1. CHUNKING CONFIGURATION
# ============================================================

# Maximum number of tokens in each chunk.
CHUNK_TOKENS = int(
    os.getenv("CHUNK_TOKENS", "400")
)

# Number of tokens shared between consecutive chunks.
CHUNK_OVERLAP = int(
    os.getenv("CHUNK_OVERLAP", "50")
)

# Tokenizer used to measure and split text.
_enc = tiktoken.get_encoding("cl100k_base")


# ============================================================
# 2. DOCLING INITIALIZATION
# ============================================================

# Docling is initialized only when a PPTX or DOCX file
# needs to be processed.
#
# Keeping one converter instance avoids initializing it
# repeatedly for every document.

_converter = None


def get_converter():
    """
    Initialize and return the Docling document converter.

    The converter is created only once and reused for
    subsequent document-processing operations.
    """

    global _converter

    if _converter is None:
        print(
            "[parser] Initializing Docling...",
            flush=True,
        )

        _converter = DocumentConverter()

        print(
            "[parser] Docling initialized successfully.",
            flush=True,
        )

    return _converter


# ============================================================
# 3. TEXT CHUNKING
# ============================================================

def _split_text(text: str) -> list[str]:
    """
    Split extracted text into overlapping token-based chunks.

    Example with:
        CHUNK_TOKENS = 400
        CHUNK_OVERLAP = 50

    Chunk 1: tokens 0–399
    Chunk 2: tokens 350–749
    Chunk 3: tokens 700–1099

    The overlap helps preserve context between chunks.
    """

    tokens = _enc.encode(text)

    chunks = []
    start = 0

    while start < len(tokens):

        end = start + CHUNK_TOKENS

        chunk = _enc.decode(
            tokens[start:end]
        )

        chunks.append(chunk)

        # Move forward while keeping the configured overlap.
        start += CHUNK_TOKENS - CHUNK_OVERLAP

    # Remove empty chunks and surrounding whitespace.
    return [
        chunk.strip()
        for chunk in chunks
        if chunk.strip()
    ]


# ============================================================
# 4. PDF PARSING
# ============================================================

def _parse_pdf(path: str) -> list[dict]:
    """
    Extract text from a PDF using PyMuPDF.

    Processing is performed page by page.

    Each generated chunk contains:
        - text: extracted text
        - page: original PDF page number

    Note:
        This implementation extracts selectable PDF text.
        Scanned PDFs requiring OCR are not supported here.
    """

    print(
        f"[parser] Extracting PDF with PyMuPDF: {path}",
        flush=True,
    )

    chunks = []
    total_characters = 0

    with fitz.open(path) as pdf:

        print(
            f"[parser] PDF pages: {len(pdf)}",
            flush=True,
        )

        for page_index, page in enumerate(pdf):

            # PDF page numbers start at 1 for users.
            page_number = page_index + 1

            # Extract selectable text from the current page.
            text = page.get_text("text").strip()

            # Ignore pages without extractable text.
            if not text:
                continue

            total_characters += len(text)

            # Split the page text into overlapping chunks.
            for piece in _split_text(text):

                chunks.append({
                    "text": piece,
                    "page": page_number,
                })

    # Reject documents where no selectable text was extracted.
    if not chunks:
        raise ValueError(
            f"No selectable text extracted from PDF: {path}. "
            "OCR fallback is not implemented yet."
        )

    print(
        f"[parser] PDF extracted: {total_characters} characters, "
        f"{len(chunks)} chunks",
        flush=True,
    )

    return chunks


# ============================================================
# 5. PPTX AND DOCX PARSING
# ============================================================

def _parse_with_docling(path: str) -> list[dict]:
    """
    Extract content from PPTX and DOCX documents using Docling.

    Docling provides structured document elements.

    Each generated chunk contains:
        - text: extracted text
        - page: page number when available

    Unlike PDF parsing, the document is traversed through
    its structured items rather than manually page by page.
    """

    converter = get_converter()

    print(
        f"[parser] Parsing with Docling: {path}",
        flush=True,
    )

    result = converter.convert(path)

    doc = result.document

    chunks = []

    # Iterate over the structured document elements.
    for item, _level in doc.iterate_items():

        text = getattr(item, "text", None)

        # Ignore elements without usable text.
        if not text or not text.strip():
            continue

        # Extract page information when available.
        page = None

        if getattr(item, "prov", None):
            page = item.prov[0].page_no

        # Split each extracted element into chunks.
        for piece in _split_text(text):

            chunks.append({
                "text": piece,
                "page": page,
            })

    return chunks


# ============================================================
# 6. MAIN DOCUMENT PARSING FUNCTION
# ============================================================

def parse_and_chunk(path: str) -> list[dict]:
    """
    Parse a document and return its text chunks.

    The parser is selected according to the file extension.

    Supported formats:
        - PDF  -> PyMuPDF
        - PPTX -> Docling
        - DOCX -> Docling

    Returns:
        A list of dictionaries containing text and page metadata.
    """

    print(
        f"[parser] Processing: {path}",
        flush=True,
    )

    extension = Path(path).suffix.lower()

    # Select the appropriate parser.
    if extension == ".pdf":

        chunks = _parse_pdf(path)

    elif extension in {".pptx", ".docx"}:

        chunks = _parse_with_docling(path)

    else:

        raise ValueError(
            f"Unsupported file extension: {extension}"
        )

    print(
        f"[parser] Extracted {len(chunks)} chunks from {path}",
        flush=True,
    )

    return chunks
