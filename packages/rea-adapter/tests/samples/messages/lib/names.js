export const PREFIX = 'app-';
export const Names = Object.freeze({ Save: 'note:save', Load: 'note:load' });
const Events = {};
Events.Opened = 'note:opened';
Events['Closed'] = `${'note'}:closed`;
export { Events };
export default { theme: 'theme:changed' };
