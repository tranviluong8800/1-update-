import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const nativeSales = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeSalesScreens.kt',
  'utf8',
);
const formatter = readFileSync(
  'android/app/src/main/java/com/viluong/ai/business/NativeMoneyFormatter.java',
  'utf8',
);

assert.ok(nativeSales.includes('LazyVerticalGrid('), 'Native customer cards must support a responsive grid.');
assert.ok(nativeSales.includes('columns=GridCells.Fixed(customerColumns)'), 'Native customer grid must honor the selected column count.');
assert.ok(nativeSales.includes('(1..3).forEach'), 'Native customer UI must expose 1, 2 and 3 column layouts.');
assert.ok(nativeSales.includes('onLongClick={heldCustomerId=customer.string("id")}'), 'Long-press must open customer quick actions.');
assert.ok(nativeSales.includes('pendingDeleteCustomerId=customer.string("id");heldCustomerId=""'), 'Long-press quick actions must expose the existing guarded delete confirmation.');
assert.ok(nativeSales.includes('if(compact) NativeMoneyFormatter.formatShortVnd(customer.number("totalSpent"))'), 'Two- and three-column cards must use compact total amounts.');
assert.ok(nativeSales.includes('else moneyText(customer.number("totalSpent"))'), 'One-column cards must keep the full money amount.');
assert.ok(formatter.includes('return remainder == 0L ? millions + "tr" : millions + "tr" + remainder;'), 'Compact millions must preserve labels such as 7tr5.');
assert.ok(formatter.includes('format(NumberFormat.getNumberInstance(VI_VN).format(thousands) + "k")') || formatter.includes('+ "k"'), 'Compact thousands must preserve labels such as 500k.');

console.log('Native customer 1/2/3-column and long-press parity: 9 assertions passed.');
