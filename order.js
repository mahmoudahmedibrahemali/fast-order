const form = document.querySelector('#configure');
const price = document.querySelector('#price');
const review = document.querySelector('#review');
const place = document.querySelector('#place');
const draftTitle = document.querySelector('#draft-title');
const draftOptions = document.querySelector('#draft-options');
const emptyOrder = document.querySelector('#cart-empty');
const usd = new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency: 'USD',
  maximumFractionDigits: 0,
});

// Sample rates for the preview. Production quotes must come from the store.
const keyRates = [29, 34, 39, 44, 49, 56, 63, 70, 76, 86, 97, 110, 125, 142, 162, 185];
const traderRates = { Any: 0, 1: 10, 2: 20, 3: 32, 4: 45 };

function addChoices(container, name, values, selected, prefix = '') {
  for (const value of values) {
    const label = document.createElement('label');
    const input = document.createElement('input');
    const caption = document.createElement('span');
    input.type = 'radio';
    input.name = name;
    input.value = value;
    input.defaultChecked = value === selected;
    caption.textContent = prefix + value;
    label.append(input, caption);
    container.append(label);
  }
}


const orderLines = document.querySelector('#order-lines');
const quantityOutput = document.querySelector('#quantity');
const runPrice = document.querySelector('#run-price');
const status = document.querySelector('#cart-status');
const less = document.querySelector('#less');
const more = document.querySelector('#more');
const addRun = document.querySelector('#add-run');
const cart = new Map();
const maxQuantity = 99;
let quantity = 1;

const specificDungeons = [
  'Altar of Fangs', 'Murder Row', 'Den of Nalorakk', 'The Blinding Vale',
  'Voidscar Arena', 'Ruby Life Pools', "Kings' Rest", 'Temple of Sethraliss',
];
const dungeonPicker = document.querySelector('#dungeon-picker');
const dungeonGrid = document.querySelector('#dungeon-grid');
const dungeonProgress = document.querySelector('#dungeon-progress');
const draftFeedback = document.querySelector('#draft-feedback');
const dungeonCounts = new Map();

function currentRuns(choices, specific) {
  const basePrice = keyRates[Number(choices.level) - 7] + traderRates[choices.trader]
    + (choices.run === 'Timer' ? 8 : 0);

  return specific
    ? [...dungeonCounts].map(([dungeon, count]) => ({
      ...choices, dungeon, quantity: count, unitPrice: basePrice + (dungeon === 'Random' ? 0 : 5),
    }))
    : [{ ...choices, quantity, unitPrice: basePrice }];
}

function assignedQuantity() {
  return [...dungeonCounts.values()].reduce((sum, count) => sum + count, 0);
}

function createDungeonRow(name) {
  const row = document.createElement('div');
  const label = document.createElement('span');
  const stepper = document.createElement('div');
  const decrease = document.createElement('button');
  const increase = document.createElement('button');
  const count = document.createElement('output');

  row.className = 'dungeon-row';
  label.textContent = name;
  stepper.className = 'quantity';
  decrease.type = increase.type = 'button';
  decrease.textContent = '−';
  increase.textContent = '+';
  decrease.setAttribute('aria-label', 'Remove one ' + name + ' run');
  increase.setAttribute('aria-label', 'Add one ' + name + ' run');
  count.setAttribute('aria-label', name + ' run count');
  decrease.addEventListener('click', () => changeDungeonCount(name, -1));
  increase.addEventListener('click', () => changeDungeonCount(name, 1));
  stepper.append(decrease, count, increase);
  row.append(label, stepper);
  dungeonGrid.append(row);
  return { name, decrease, increase, count };
}

function changeDungeonCount(name, delta) {
  const count = (dungeonCounts.get(name) ?? 0) + delta;
  if (count < 0 || (delta > 0 && assignedQuantity() >= quantity)) return;
  if (count === 0) dungeonCounts.delete(name);
  else dungeonCounts.set(name, count);
  updateSummary();
}

function runKey(run) {
  return JSON.stringify([run.level, run.run, run.trader, run.dungeon]);
}

function runOptions(run) {
  const loot = run.trader === 'Any' ? 'Any loot trader' : run.trader + ' loot trader' + (run.trader === '1' ? '' : 's');
  return [run.run, loot, run.dungeon].join(' · ');
}

function orderTotal(runs) {
  return runs.reduce((total, run) => total + run.unitPrice * run.quantity, 0);
}

function updateSummary() {
  const choices = Object.fromEntries(new FormData(form));
  const specific = choices.dungeon === 'Specific Dungeons';
  const runs = currentRuns(choices, specific);
  const assigned = specific ? assignedQuantity() : 0;
  const remaining = specific ? quantity - assigned : 0;
  dungeonPicker.hidden = !specific;
  dungeonProgress.value = assigned + ' / ' + quantity + ' selected';
  for (const { name, decrease, increase, count } of dungeonRows) {
    const selected = dungeonCounts.get(name) ?? 0;
    count.value = selected;
    decrease.disabled = selected === 0;
    increase.disabled = remaining <= 0;
  }

  draftTitle.textContent = '+' + choices.level;
  draftOptions.textContent = runOptions(choices);
  quantityOutput.value = quantity;
  less.disabled = quantity <= Math.max(1, assigned);
  more.disabled = quantity === maxQuantity;
  runPrice.textContent = usd.format(orderTotal(runs));

  const limitReached = runs.some(run => (cart.get(runKey(run))?.quantity ?? 0) + run.quantity > maxQuantity);
  draftFeedback.textContent = remaining > 0
    ? 'Select ' + remaining + ' more ' + (remaining === 1 ? 'run' : 'runs') + ' in the dungeon list.'
    : limitReached ? 'This run has reached the order limit.' : '';
  draftFeedback.hidden = !draftFeedback.textContent;
  addRun.disabled = remaining > 0 || limitReached;
  emptyOrder.hidden = cart.size > 0;
  place.disabled = cart.size === 0;
  orderLines.hidden = cart.size === 0;

  const formatted = usd.format(orderTotal([...cart.values()]));
  if (price.value === formatted) return;

  price.value = formatted;
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (const animation of price.getAnimations()) animation.cancel();
    price.animate([{ opacity: 0.55, transform: 'translateY(3px)' }, { opacity: 1, transform: 'none' }],
      { duration: 200, easing: 'ease-out' });
  }
}

function renderCart() {
  orderLines.replaceChildren();
  for (const [key, run] of cart) {
    const line = document.createElement('li');
    const description = document.createElement('div');
    const title = document.createElement('strong');
    const options = document.createElement('small');
    const actions = document.createElement('div');
    const subtotal = document.createElement('strong');
    const remove = document.createElement('button');
    title.textContent = '+' + run.level + ' × ' + run.quantity;
    options.textContent = runOptions(run);
    subtotal.textContent = usd.format(run.unitPrice * run.quantity);
    remove.type = 'button';
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', 'Remove ' + title.textContent + ' (' + options.textContent + ')');
    remove.addEventListener('click', () => {
      cart.delete(key);
      renderCart();
      updateSummary();
      const next = orderLines.querySelector('button') ?? form.querySelector('input[name=level]:checked');
      next.focus();
      status.textContent = 'Removed ' + title.textContent + ' from your order.';
    });
    description.append(title, options);
    actions.append(subtotal, remove);
    line.append(description, actions);
    orderLines.append(line);
  }
}

function changeQuantity(delta) {
  const specific = form.elements.dungeon.value === 'Specific Dungeons';
  const minimum = Math.max(1, specific ? assignedQuantity() : 0);
  quantity = Math.max(minimum, Math.min(maxQuantity, quantity + delta));
  updateSummary();
}

addChoices(document.querySelector('#levels'), 'level', keyRates.map((_, i) => i + 7), 15, '+');
addChoices(document.querySelector('#traders'), 'trader', ['Any', 1, 2, 3, 4], 'Any');
const dungeonRows = [...specificDungeons, 'Random'].map(createDungeonRow);
form.addEventListener('change', event => {
  if (event.target.name === 'dungeon') dungeonCounts.clear();
  updateSummary();
});
window.addEventListener('pageshow', updateSummary);
less.addEventListener('click', () => changeQuantity(-1));
more.addEventListener('click', () => changeQuantity(1));
addRun.addEventListener('click', () => {
  if (addRun.disabled) return;
  const choices = Object.fromEntries(new FormData(form));
  const runs = currentRuns(choices, choices.dungeon === 'Specific Dungeons');
  for (const run of runs) {
    const key = runKey(run);
    const totalQuantity = (cart.get(key)?.quantity ?? 0) + run.quantity;
    cart.set(key, { ...run, quantity: totalQuantity });
  }
  status.textContent = 'Added ' + quantity + ' × +' + choices.level + '. You can select another key.';
  quantity = 1;
  dungeonCounts.clear();
  renderCart();
  updateSummary();
  form.querySelector('input[name=level]:checked').focus();
});
updateSummary();


function reviewRow(label, amount, options) {
  const row = document.createElement('div');
  const term = document.createElement('dt');
  const value = document.createElement('dd');
  term.textContent = label;
  value.textContent = amount;
  if (options) {
    const subtitle = document.createElement('small');
    subtitle.textContent = options;
    term.append(subtitle);
  }
  row.append(term, value);
  return row;
}

place.addEventListener('click', () => {
  const runs = [...cart.values()];
  const rows = runs.map(run => reviewRow('+' + run.level + ' × ' + run.quantity,
    usd.format(run.unitPrice * run.quantity), runOptions(run)));
  document.querySelector('#review-details').replaceChildren(...rows,
    reviewRow('Total estimate', price.value));
  review.showModal();
});


