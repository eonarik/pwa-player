// server/src/plugins/zvuk/test-zvuk.js

import 'dotenv/config';
import { searchMetadataStrict } from './service.js';
import { ZvukAPI } from './sberzvuk-api.js';
import { getArtistSearchVariants } from '../../shared/aliases.js';

// ==========================================
// НАСТРОЙКИ ДЛЯ ТЕСТА (МЕНЯЙ ТОЛЬКО ЗДЕСЬ)
// ==========================================
const ARTIST = 'The Hatters';
const TITLE = 'Танцы';
// ==========================================

async function getToken() {
  // Приоритет — токен из .env
  if (process.env.ZVUK_TOKEN) {
    return process.env.ZVUK_TOKEN;
  }

  // Запасной вариант — анонимный токен
  console.log('ZVUK_TOKEN не найден, получение анонимного токена...');
  try {
    const anonymousToken = await ZvukAPI.getAnonymousToken();
    return anonymousToken;
  } catch (e) {
    console.error('Не удалось получить анонимный токен:', e.message);
    throw e;
  }
}

async function test() {
  try {
    const token = await getToken();
    const api = new ZvukAPI(token);

    // 1. Проверяем, как отработали алиасы
    const artistVariants = getArtistSearchVariants(ARTIST);
    let targetArtists = artistVariants;
    if (artistVariants.length > 1) {
      targetArtists = artistVariants.slice(1); // Берем только алиасы
    }

    const searchQueries = targetArtists.length > 0 ? targetArtists.map((a) => `${a} ${TITLE}`) : [TITLE];
    // 2. Что реально возвращает Звук на эти запросы?
    for (const query of searchQueries) {
      const searchData = await api.execute('getSearchAll', { query, limit: 5 });
      const rawTracks = searchData?.search?.tracks?.items || [];

      if (rawTracks.length === 0) {
        continue;
      }

      for (const t of rawTracks) {
      }
    }

    // 3. Что вернет наша функция searchMetadataStrict?
    const result = await searchMetadataStrict(ARTIST, TITLE, USER_TOKEN);

    if (result) {
    } else {
    }
  } catch (err) {
    console.error('Ошибка:', err);
  }
}

test();
