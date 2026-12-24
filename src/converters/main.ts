import fs from "node:fs";
import path from "node:path";

import { MAX_CONVERT_PROCESS } from "../helpers/env";
import {
  normalizeFiletype,
  normalizeOutputFiletype,
  splitFileName,
} from "../helpers/normalizeFiletype";
import { moveToUniquePath } from "../helpers/uniquePath";
import { ConverterError } from "./errors";
import { convert as convertassimp, properties as propertiesassimp } from "./assimp";
import { convert as convertCalibre, properties as propertiesCalibre } from "./calibre";
import { convert as convertDasel, properties as propertiesDasel } from "./dasel";
import { convert as convertDjvu, properties as propertiesDjvu } from "./djvu";
import { convert as convertDvisvgm, properties as propertiesDvisvgm } from "./dvisvgm";
import { convert as convertFFmpeg, properties as propertiesFFmpeg } from "./ffmpeg";
import {
  convert as convertGraphicsmagick,
  properties as propertiesGraphicsmagick,
} from "./graphicsmagick";
import { convert as convertImagemagick, properties as propertiesImagemagick } from "./imagemagick";
import { convert as convertInkscape, properties as propertiesInkscape } from "./inkscape";
import { convert as convertLibheif, properties as propertiesLibheif } from "./libheif";
import { convert as convertLibjxl, properties as propertiesLibjxl } from "./libjxl";
import { convert as convertLibreOffice, properties as propertiesLibreOffice } from "./libreoffice";
import { convert as convertMarkitdown, properties as propertiesMarkitdown } from "./markitdown";
import { convert as convertMsgconvert, properties as propertiesMsgconvert } from "./msgconvert";
import { convert as convertOcr, properties as propertiesOcr } from "./ocr";
import { convert as convertPdfpages, properties as propertiesPdfpages } from "./pdfpages";
import { convert as convertPdfslides, properties as propertiesPdfslides } from "./pdfslides";
import { convert as convertSmart, properties as propertiesSmart } from "./smart";
import { convert as convertOxidocs, properties as propertiesOxidocs } from "./oxidocs";
import { convert as convertPandoc, properties as propertiesPandoc } from "./pandoc";
import { convert as convertPdftops, properties as propertiesPdftops } from "./pdftops";
import { convert as convertPotrace, properties as propertiesPotrace } from "./potrace";
import { convert as convertRendered, properties as propertiesRendered } from "./rendered";
import { convert as convertresvg, properties as propertiesresvg } from "./resvg";
import { convert as convertVcf, properties as propertiesVcf } from "./vcf";
import { convert as convertImage, properties as propertiesImage } from "./vips";
import { convert as convertVtracer, properties as propertiesVtracer } from "./vtracer";
import { printWordHtml } from "./wordHtml";
import { convert as convertxelatex, properties as propertiesxelatex } from "./xelatex";

// This should probably be reconstructed so that the functions are not imported instead the functions hook into this to make the converters more modular

const properties: Record<
  string,
  {
    properties: {
      from: Record<string, string[]>;
      to: Record<string, string[]>;
      options?: Record<
        string,
        Record<
          string,
          {
            description: string;
            type: string;
            default: number;
          }
        >
      >;
    };
    converter: (
      filePath: string,
      fileType: string,
      convertTo: string,
      targetPath: string,

      options?: unknown,
    ) => unknown;
  }
> = {
  // personal addition: Markdown/LaTeX to PDF (and Markdown to HTML) looking like the preview
  rendered: {
    properties: propertiesRendered,
    converter: convertRendered,
  },
  // personal addition: every page of a PDF as an image (Inkscape and vips below only do page 1)
  pdfpages: {
    properties: propertiesPdfpages,
    converter: convertPdfpages,
  },
  // Prioritize Inkscape for EMF files as it handles them better than ImageMagick
  inkscape: {
    properties: propertiesInkscape,
    converter: convertInkscape,
  },
  libjxl: {
    properties: propertiesLibjxl,
    converter: convertLibjxl,
  },
  resvg: {
    properties: propertiesresvg,
    converter: convertresvg,
  },
  vips: {
    properties: propertiesImage,
    converter: convertImage,
  },
  libheif: {
    properties: propertiesLibheif,
    converter: convertLibheif,
  },
  xelatex: {
    properties: propertiesxelatex,
    converter: convertxelatex,
  },
  // djvu before calibre so the dedicated ddjvu converter wins for DjVu files
  djvu: {
    properties: propertiesDjvu,
    converter: convertDjvu,
  },
  calibre: {
    properties: propertiesCalibre,
    converter: convertCalibre,
  },
  dasel: {
    properties: propertiesDasel,
    converter: convertDasel,
  },
  libreoffice: {
    properties: propertiesLibreOffice,
    // personal addition: Word HTML (.doc saved as a web page) to PDF is printed by Chromium
    converter: printWordHtml(convertLibreOffice),
  },
  oxidocs: {
    properties: propertiesOxidocs,
    converter: convertOxidocs,
  },
  pandoc: {
    properties: propertiesPandoc,
    converter: convertPandoc,
  },
  msgconvert: {
    properties: propertiesMsgconvert,
    converter: convertMsgconvert,
  },
  dvisvgm: {
    properties: propertiesDvisvgm,
    converter: convertDvisvgm,
  },
  imagemagick: {
    properties: propertiesImagemagick,
    converter: convertImagemagick,
  },
  graphicsmagick: {
    properties: propertiesGraphicsmagick,
    converter: convertGraphicsmagick,
  },
  assimp: {
    properties: propertiesassimp,
    converter: convertassimp,
  },
  ffmpeg: {
    properties: propertiesFFmpeg,
    converter: convertFFmpeg,
  },
  potrace: {
    properties: propertiesPotrace,
    converter: convertPotrace,
  },
  vtracer: {
    properties: propertiesVtracer,
    converter: convertVtracer,
  },
  vcf: {
    properties: propertiesVcf,
    converter: convertVcf,
  },
  markitDown: {
    properties: propertiesMarkitdown,
    converter: convertMarkitdown,
  },
  pdftops: {
    properties: propertiesPdftops,
    converter: convertPdftops,
  },
  // personal addition: OCR for image-only PDFs (from github.com/IlkhamAbdillah/pdf2md)
  ocr: {
    properties: propertiesOcr,
    converter: convertOcr,
  },
  // personal addition: AI vision for slides and diagrams (pdf2md-smart from github.com/IlkhamAbdillah/pdf2md)
  smart: {
    properties: propertiesSmart,
    converter: convertSmart,
  },
  // personal addition: PDF to PowerPoint/ODP through LibreOffice Impress
  pdfslides: {
    properties: propertiesPdfslides,
    converter: convertPdfslides,
  },
};

function chunks<T>(arr: T[], size: number): T[][] {
  if (size <= 0) {
    return [arr];
  }
  return Array.from({ length: Math.ceil(arr.length / size) }, (_: T, i: number) =>
    arr.slice(i * size, i * size + size),
  );
}

/** Statuses mainConverter reports when a conversion did not happen. */
const CONVERSION_FAILED: ReadonlySet<string> = new Set([
  "File type not supported",
  "Failed, check logs",
]);

/** Prefix of a failure status that carries a message for the user (from a ConverterError). */
const FAILED_PREFIX = "Failed: ";

/** True when the status says the conversion did not happen. */
export const isConversionFailure = (status: string) =>
  CONVERSION_FAILED.has(status) || status.startsWith(FAILED_PREFIX);

/** Status of a conversion that reported success but only wrote empty files. */
export const EMPTY_OUTPUT = "Converter produced an empty file";

export type FileResult = {
  /** Path of the input file. */
  input: string;
  /** Names of the files written to outputDir (several for multi-page outputs, none on failure). */
  outputs: string[];
  /** "Done", "File type not supported", "Failed, check logs" or a converter-specific message. */
  status: string;
};

/**
 * Picks the outputs a converter wrote for targetPath: the file itself, plus numbered siblings
 * such as doc-1.png, doc-2.png that some converters write instead (one per page or frame). Other
 * files (logs, aux files) are ignored. Sorted in numeric order.
 */
export function findOutputFiles(dirEntries: string[], targetPath: string): string[] {
  const parsed = path.parse(targetPath);
  return dirEntries
    .filter((f) => {
      if (f === parsed.base) {
        return true;
      }
      return (
        f.startsWith(`${parsed.name}-`) &&
        f.endsWith(parsed.ext) &&
        /^\d+$/.test(f.slice(parsed.name.length + 1, f.length - parsed.ext.length))
      );
    })
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

/** Output file name for an input: its stem plus the canonical extension of the target. */
export function outputFileName(fileName: string, convertTo: string): string {
  const { filetype, stem } = parseFileName(fileName);
  const ext = normalizeOutputFiletype(convertTo);
  return filetype === "" ? `${fileName}.${ext}` : `${stem}.${ext}`;
}

/**
 * Converts every input file and moves the results into outputDir, never overwriting a file that
 * is already there (a taken name becomes "name (1).ext"). Nothing is moved for a failed
 * conversion, and empty files are never moved. Each file is converted in its own fresh
 * folder under workDir, so outputs of different files cannot mix; the folder is removed
 * afterwards. Runs at most MAX_CONVERT_PROCESS conversions at once (0 = all at once). onFileDone
 * is called as soon as a file finishes.
 */
export async function handleConvert({
  inputPaths,
  outputDir,
  workDir,
  convertTo,
  converterName,
  onFileDone,
  convertFile = mainConverter,
}: {
  inputPaths: string[];
  outputDir: string;
  workDir: string;
  convertTo: string;
  converterName?: string;
  onFileDone?: (result: FileResult) => void;
  /** The conversion itself; tests replace it. */
  convertFile?: typeof mainConverter;
}): Promise<FileResult[]> {
  await fs.promises.mkdir(outputDir, { recursive: true });
  await fs.promises.mkdir(workDir, { recursive: true });

  const results: FileResult[] = [];

  for (const chunk of chunks(inputPaths, MAX_CONVERT_PROCESS)) {
    const chunkResults = await Promise.all(
      chunk.map(async (input) => {
        const fileName = path.basename(input);
        const fileType = normalizeFiletype(parseFileName(fileName).filetype);
        const newFileName = outputFileName(fileName, convertTo);

        const fileWorkDir = await fs.promises.mkdtemp(path.join(workDir, "file-"));
        try {
          const targetPath = path.join(fileWorkDir, newFileName);
          const status = await convertFile(
            input,
            fileType,
            convertTo,
            targetPath,
            {},
            converterName,
          );

          // A failed converter can leave a half-written or empty file behind: such files stay in
          // the work folder (removed below) and never reach outputDir.
          const outputs: string[] = [];
          if (isConversionFailure(status)) {
            const result: FileResult = { input, outputs, status };
            onFileDone?.(result);
            return result;
          }
          const produced = findOutputFiles(await fs.promises.readdir(fileWorkDir), targetPath);
          const nonEmpty: string[] = [];
          for (const name of produced) {
            const { size } = await fs.promises.stat(path.join(fileWorkDir, name));
            if (size > 0) nonEmpty.push(name);
          }
          if (produced.length > 0 && nonEmpty.length === 0) {
            const result: FileResult = { input, outputs, status: EMPTY_OUTPUT };
            onFileDone?.(result);
            return result;
          }
          for (const name of nonEmpty) {
            outputs.push(await moveToUniquePath(path.join(fileWorkDir, name), outputDir, name));
          }

          const result: FileResult = { input, outputs, status };
          onFileDone?.(result);
          return result;
        } finally {
          await fs.promises.rm(fileWorkDir, { recursive: true, force: true });
        }
      }),
    );
    results.push(...chunkResults);
  }

  return results;
}

async function mainConverter(
  inputFilePath: string,
  fileTypeOriginal: string,
  convertTo: string,
  targetPath: string,
  options?: unknown,
  converterName?: string,
) {
  const fileType = normalizeFiletype(fileTypeOriginal);

  let converterFunc: (typeof properties)["libjxl"]["converter"] | undefined;

  if (converterName) {
    converterFunc = properties[converterName]?.converter;
  } else {
    // Iterate over each converter in properties
    for (const name in properties) {
      const converterObj = properties[name];

      if (!converterObj) {
        break;
      }

      for (const key in converterObj.properties.from) {
        if (
          converterObj?.properties?.from[key]?.includes(fileType) &&
          converterObj?.properties?.to[key]?.some(
            (target) => normalizeFiletype(target) === convertTo,
          )
        ) {
          converterFunc = converterObj.converter;
          converterName = name;
          break;
        }
      }
      if (converterFunc) {
        break;
      }
    }
  }

  if (!converterFunc) {
    console.log(`No available converter supports converting from ${fileType} to ${convertTo}.`);
    return "File type not supported";
  }

  try {
    const result = await converterFunc(inputFilePath, fileType, convertTo, targetPath, options);

    console.log(
      `Converted ${inputFilePath} from ${fileType} to ${convertTo} successfully using ${converterName}.`,
      result,
    );

    if (typeof result === "string") {
      return result;
    }

    return "Done";
  } catch (error) {
    console.error(
      `Failed to convert ${inputFilePath} from ${fileType} to ${convertTo} using ${converterName}.`,
      error,
    );
    return error instanceof ConverterError ? FAILED_PREFIX + error.message : "Failed, check logs";
  }
}

const possibleTargets: Record<string, Record<string, string[]>> = {};

for (const converterName in properties) {
  const converterProperties = properties[converterName]?.properties;

  if (!converterProperties) continue;

  for (const key in converterProperties.from) {
    const fromList = converterProperties.from[key];
    const toList = converterProperties.to[key];

    if (!fromList || !toList) continue;

    for (const ext of fromList) {
      if (!possibleTargets[ext]) possibleTargets[ext] = {};

      if (!possibleTargets[ext][converterName]) {
        possibleTargets[ext][converterName] = [...toList];
      } else {
        possibleTargets[ext][converterName] = [
          ...new Set([...possibleTargets[ext][converterName], ...toList]),
        ];
      }
    }
  }
}

export const getPossibleTargets = (from: string): Record<string, string[]> => {
  const fromClean = normalizeFiletype(from);

  return possibleTargets[fromClean] || {};
};

const possibleInputs: string[] = [];
for (const converterName in properties) {
  const converterProperties = properties[converterName]?.properties;

  if (!converterProperties) continue;

  for (const key in converterProperties.from) {
    for (const extension of converterProperties.from[key] ?? []) {
      if (!possibleInputs.includes(extension)) {
        possibleInputs.push(extension);
      }
    }
  }
}
possibleInputs.sort();

/**
 * Splits a file name into filetype and stem using the registered input extensions, so compound
 * formats like "nii.gz" resolve to "nii.gz" instead of just "gz".
 */
export const parseFileName = (fileName: string): { filetype: string; stem: string } =>
  splitFileName(fileName, possibleInputs);

const allTargets: Record<string, string[]> = {};

for (const converterName in properties) {
  const converterProperties = properties[converterName]?.properties;

  if (!converterProperties) continue;

  const targets = new Set<string>();
  for (const key in converterProperties.to) {
    for (const ext of converterProperties.to[key] || []) {
      targets.add(ext);
    }
  }
  allTargets[converterName] = Array.from(targets);
}

export const getTargetsForConverter = (converter: string): string[] => {
  return allTargets[converter] || [];
};

export const getAllTargets = () => {
  return allTargets;
};

const allInputs: Record<string, string[]> = {};
for (const converterName in properties) {
  const converterProperties = properties[converterName]?.properties;

  if (!converterProperties) continue;

  const inputs = new Set<string>();
  for (const key in converterProperties.from) {
    for (const ext of converterProperties.from[key] || []) {
      inputs.add(ext);
    }
  }
  allInputs[converterName] = Array.from(inputs);
}

export const getAllInputs = (converter: string) => {
  return allInputs[converter] || [];
};

/**
 * @internal For testing only. Do not use in production.
 * Tests need direct access to cover all branches of converter discovery and chunking logic.
 */
export { chunks, mainConverter };
