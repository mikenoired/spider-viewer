# Компоненты Roadmap 2.0

[Архитектура проекта](../docs/architecture.md) · [Карта](../src/components/cable-map/cable-map-view/) · [Сцена и инспектор](../src/components/cable-map/cable-map-view/section/)

| Файлы внутри src                                                                           | Ответственность                                                 |
| ------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| components/layout/app-shell.tsx                                                            | Общее меню, компактное состояние и выдвижная навигация          |
| routes/__root.tsx, styles.css, components/ui/{dialog,alert-dialog,sheet,dropdown-menu}.tsx | Видимая высота окна, прокрутка, касание и стекло                |
| components/cable-map/group-progress-sheet.tsx                                              | Комната, черновик, передача id строки в showCable               |
| cable-map-view/index.tsx, section/unit-section.tsx, section/map-selection.ts               | Выбор, общие инструменты, закрепление, поиск и фильтр           |
| section/trace.ts, section/trace-panel.tsx                                                  | Индекс, порядок точек, неоднозначность и отсутствие координат   |
| section/model-view.tsx, section/scene.ts                                                   | Жесты, камера, подсветка этажей, освобождение ресурсов          |
| flat-map.tsx, use-map-viewport.ts, path-layer.tsx                                          | Выбранное помещение, масштаб и существующий узел шахты на схеме |
| section/map-toolbar.tsx, section/progress-bar.tsx                                          | Общие счётчики и первоочередные кабели                          |
| installation-kanban-board.tsx, cable-task-import-card.tsx, history-panel.tsx               | Канбан, форма задания, локальная прокрутка и фильтры            |
| routes/app/{history,database}.tsx, components/auth/user-management-panel.tsx               | Таблицы и действия со строками                                  |

Короткие пути к карте отсчитываются от components/cable-map/cable-map-view/ и section/ внутри неё. Канбан и редактор расположены в components/cable-map/.
