// server/src/shared/errors.js

export const getErrorStatus = (e) => {
  // Обрабатываем сетевые ошибки и ошибки, созданные выше
  let code = 'UNKNOWN_ERROR';
  let message = e.message || 'Unknown fetch error';

  // Если ошибка была создана нами (HTTP-ошибка)
  if (e.code && e.code.startsWith('HTTP_')) {
    code = e.code;
  }
  // Если это сетевая ошибка в Node.js (начиная с v18)
  else if (e.cause && e.cause.code) {
    code = e.cause.code; // Например, ECONNREFUSED, ENOTFOUND
    message = `${message} (${e.cause.message || e.cause.code})`;
  }
  // Если это TypeError в браузере (Failed to fetch)
  else if (e instanceof TypeError) {
    code = 'NETWORK_ERROR';
    // В браузере больше ничего не получить, но можно проверить статус сети
    if (!navigator.onLine) {
      message = 'Network is offline';
      code = 'OFFLINE';
    }
  }
  // Если запрос был отменён
  else if (e.name === 'AbortError') {
    code = 'ABORTED';
  }

  return {
    code,
    message,
  };
};

export class AppError extends Error {
  constructor(message, status = 500, code = 'APP_ERROR') {
    super(message);
    this.name = 'AppError';
    this.status = status;
    this.code = code;
  }
}

export class ValidationError extends AppError {
  constructor(message) {
    super(message, 400, 'VALIDATION_ERROR');
    this.name = 'ValidationError';
  }
}

export class AuthError extends AppError {
  constructor(message = 'Authorization required') {
    super(message, 401, 'AUTH_ERROR');
    this.name = 'AuthError';
  }
}

export class YandexApiError extends AppError {
  constructor(status, message) {
    super(message, status, 'YANDEX_API_ERROR');
    this.name = 'YandexApiError';
  }
}
