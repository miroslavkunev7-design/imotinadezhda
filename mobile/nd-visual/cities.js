// Cycle the three existing cards. Keep their original links and event handlers.
(function () {
  'use strict';
  const cities = document.querySelector('.nd-home-mobile .nd-cities');
  if (!cities || cities.children.length < 2) return;
  document.querySelector('.nd-prev').addEventListener('click', function () {
    cities.prepend(cities.lastElementChild);
  });
  document.querySelector('.nd-next').addEventListener('click', function () {
    cities.append(cities.firstElementChild);
  });
})();
