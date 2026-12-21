import { defineSheet } from "../src/index.js";

/** Definition shared by the tests. Every name and value in the tests is invented. */
export const products = defineSheet({
  code: { type: "text", synonyms: ["SKU", "Product code", "კოდი", "არტიკული", "артикул", "код товара"], key: true },
  name: { type: "text", synonyms: ["Product", "Product name", "დასახელება", "სახელი", "наименование"], required: true },
  variant: { type: "text", synonyms: ["Size", "Color", "ზომა", "ფერი", "размер", "цвет"] },
  price: { type: "money", synonyms: ["Unit price", "ფასი", "ერთეულის ფასი", "цена"], required: true },
  stock: { type: "integer", synonyms: ["Qty", "Quantity", "რაოდენობა", "მარაგი", "количество", "кол-во", "остаток"] },
});
