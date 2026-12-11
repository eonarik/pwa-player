// src/shared/upload.ts

/**
 * Файл с таким именем уже есть в папке назначения, а перезапись не запрошена.
 * Плагины, принимающие файлы, бросают её, чтобы ядро могло спросить
 * пользователя: перезаписать, переименовать или отменить.
 */
export class UploadConflictError extends Error {
  readonly fileName: string;

  constructor(fileName: string) {
    super(`Файл «${fileName}» уже существует`);
    this.name = 'UploadConflictError';
    this.fileName = fileName;
  }
}
