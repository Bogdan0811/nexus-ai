// Общее изменяемое состояние, которое присваивают несколько модулей (импорт ES-модулей только для чтения).
export const clientState = {
  cxAttackCall: false, // флаг звонка включила constitutionAttack (снимаем только его)
  lastHeld: null,
};
