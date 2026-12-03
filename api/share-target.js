// Web Share Target — запасной путь без Service Worker.
// Обычно POST /share-target/drop перехватывает sw.js и сам передаёт фото в Drop.
// Если SW ещё не активен (первый запуск сразу после установки) или его нет (превью Vercel),
// запрос доходит сюда: файлы не принимаем и не храним, а открываем Drop с подсказкой
// «добавьте фото вручную» (/?action=drop&share=nosw).
module.exports = function handler(req, res) {
  res.statusCode = 303;
  res.setHeader('Location', '/?action=drop&share=nosw');
  res.setHeader('Cache-Control', 'no-store');
  res.end();
};
