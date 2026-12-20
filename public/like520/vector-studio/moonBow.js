// One neck attachment. Palette sampled from 月光圆舞, independent of its outfit layers.
export const moonBow={
  id:'cloth-8101220',name:'月光领结',slot:'bow',bodyFamily:'studio',
  parts:[{
    key:'whole',name:'月光领结',color:'#594572',fitAsUnit:true,
    bounds:[207,198,260,237],smooth:true,
    rings:[[[233.5,202],[224,202],[212,198.5],[208,200],[208,209],[208,218],[212,220],
      [223,217],[216,232],[222,231],[225,236],[233.5,218],[242,236],[245,231],[251,232],
      [244,217],[255,220],[259,218],[259,209],[259,200],[255,198.5],[243,202]]],
    regions:[
      {key:'tails',name:'垂带',defaultColor:'#44315e',curveD:
        'M222 216L234 210L245 216L254 237H213Z'},
      {key:'folds',name:'缎面褶光',defaultColor:'#9075ac',curveD:
        'M209 200Q219 202 229 208Q215 204 209 200Z M258 200Q248 202 238 208Q252 204 258 200Z M210 217Q219 211 229 211L213 216Z M257 217Q248 211 238 211L254 216Z M229 216L223 230L231 217Z M238 216L244 230L236 217Z'},
      {key:'piping',name:'金丝镶边',defaultColor:'#f0c779',curveD:
        'M211 198Q209 210 211 221L212.4 221Q210.4 210 212.4 198Z M256 198Q258 210 256 221L254.6 221Q256.6 210 254.6 198Z M217 228L226 232L226.6 230.6L217 226.5Z M250 228L241 232L240.4 230.6L250 226.5Z'},
      {key:'setting',name:'夜空',defaultColor:'#302549',curveD:
        'M224 210a9.5 9.5 0 1 0 19 0a9.5 9.5 0 1 0 -19 0Z',raised:true},
      {key:'moon',name:'弯月',defaultColor:'#f0c779',curveD:
        'M233 201.7A8.3 8.3 0 1 0 241.5 212.2A7.05 7.05 0 0 1 233 201.7Z',raised:true},
      {key:'star',name:'星芒',defaultColor:'#fff6cc',curveD:
        'M236 203.6Q236.8 207.4 240 208.1Q236.8 208.8 236 212.6Q235.2 208.8 232 208.1Q235.2 207.4 236 203.6Z',raised:true},
    ],
  }],
};
