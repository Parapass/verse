// @name Discord link
// @description Adds "Copy link without preview" to track menus, for Discord.

verse.addMenuItem({
  label: 'Copy link without preview',
  icon: 'copy',
  run: (id) => navigator.clipboard.writeText(`<https://www.deezer.com/track/${id}>`),
})
