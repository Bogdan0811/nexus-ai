<?php
/* NEXUS Банк · демо — пример конфигурации.
   Скопируйте этот файл в config.php (в ту же папку) и заполните значения.
   config.php не должен попадать в репозиторий; .htaccess запрещает отдавать config*.php по HTTP. */
return [
    // База данных MySQL / MariaDB (Plesk → «Базы данных» → «Добавить базу данных»)
    'db' => [
        'host' => 'localhost',
        'port' => 3306,
        'name' => 'nexus_bcc',
        'user' => 'nexus_bcc',
        'pass' => 'PASTE_DB_PASSWORD_HERE',
    ],

    // Длинная случайная строка (≥ 32 символов): ключ для HMAC (хеши IP в журналах и лимитах).
    // Например: откройте https://bcc.itudron.ru/install.php — он покажет случайную строку, или придумайте свою.
    'app_secret' => 'CHANGE_ME_TO_A_LONG_RANDOM_STRING',

    // Google Gemini для ИИ-помощника (необязательно). Пусто — помощник отвечает заготовкой.
    'gemini_key' => '',
    'gemini_model' => 'gemini-3.5-flash-lite',

    // Одноразовый токен для migrate.php (от 16 символов): https://…/migrate.php?token=…
    // Пусто — migrate.php доступен только вошедшему аналитику. После миграции токен можно стереть.
    'migrate_token' => '',

    // ElevenLabs для живой озвучки реплик (api/tts.php). Пусто — голос браузера.
    'elevenlabs_key' => '',

    // Часовой пояс приложения (все даты в БД — в нём)
    'timezone' => 'Asia/Almaty',

    // true — показывать текст ошибок сервера в ответах API (только на время отладки!)
    'debug' => false,
];
