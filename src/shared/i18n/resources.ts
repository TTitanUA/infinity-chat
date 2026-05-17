export const resources = {
  ru: {
    translation: {
      app: {
        name: 'Infinity Chat',
        projectFallback: 'Проект не выбран',
      },
      titleBar: {
        projectLabel: 'Проект',
        commandPalette: 'Ctrl+K',
        openSettings: 'Открыть настройки',
        minimize: 'Свернуть',
        maximize: 'Развернуть',
        restore: 'Восстановить',
        close: 'Закрыть',
        healthy: 'Система активна',
      },
      common: {
        cancel: 'Отмена',
        done: 'Готово',
        open: 'Открыть',
        newProject: 'Новый проект',
        search: 'Поиск',
        basic: 'Basic',
        advanced: 'Advanced',
        expert: 'Expert',
      },
      routes: {
        setup: {
          title: 'Первичная настройка',
          description: 'Короткий мастер подключит локальные данные, язык и базовый провайдер.',
          primaryAction: 'Начать настройку',
        },
        health: {
          title: 'Состояние приложения',
          description: 'Тихая проверка базы, провайдеров, моделей, embeddings и фоновых задач.',
        },
        projects: {
          title: 'Проекты',
          searchPlaceholder: 'Найти проект...',
          all: 'Все',
          chat: 'Chat',
          story: 'Story',
          roleplay: 'Roleplay',
          filter: 'Расширенные фильтры',
          identityLabel: 'Основное проекта: {{name}}',
          metadataLabel: 'Метаданные проекта: {{name}}',
          updatedLabel: 'Обновлено: {{value}}',
          emptyStatus: 'Требуется провайдер',
          status: {
            providerRequired: 'Требуется провайдер',
            draft: 'Черновик',
          },
        },
        newProject: {
          title: 'Новый проект',
          description: 'Stage 1 фиксирует shell визарда. Создание Chat-проекта появится в Stage 5.',
        },
        project: {
          title: 'Проект',
          description:
            'Рабочее пространство проекта готово принять чатовый экран на следующих этапах.',
        },
        session: {
          title: 'Сессия',
          description: 'Маршрут сессии готов для будущего message runtime.',
        },
        settings: {
          title: 'Настройки',
          language: 'Язык интерфейса',
          languageValue: 'Русский',
          theme: 'Тема',
          themeValue: 'Infinity Dark',
          mode: 'Режим настроек',
          localData: 'Хранить данные локально',
          localDataDescription: 'Все данные остаются на этом устройстве',
          active: 'Активно',
          tabs: {
            general: 'Общие',
            providers: 'Провайдеры',
            models: 'Модели',
            memory: 'Память',
            interface: 'Интерфейс',
            expert: 'Эксперт',
          },
        },
      },
      composer: {
        placeholder: 'Напишите сообщение...',
        attach: 'Прикрепить',
        macros: 'Макросы',
        suggestions: 'Подсказки',
        send: 'Отправить',
      },
    },
  },
} as const;
