/**
 * Carga la librería «docx». No unir con word.js ni cambiar por un import.
 *
 * Vercel busca los archivos de cada función según se escriben (import) y después
 * los convierte a require. Con «docx», cada forma usa un archivo distinto: subía
 * uno y al arrancar buscaba el otro, y todo el panel respondía con un error 500.
 * Al pedirla aquí con require, el archivo que sube es el que se usa.
 */
module.exports = { docx: require("docx") };
