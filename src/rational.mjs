// Exact rational arithmetic so every transferred fraction, total and purity can
// be reconciled without floating point rounding.
function gcd(a,b){a=a<0n?-a:a;b=b<0n?-b:b;while(b)[a,b]=[b,a%b];return a||1n;}
export class Rational{
  constructor(n,d=1n){
    n=BigInt(n);d=BigInt(d);
    if(d===0n)throw new RangeError('Rational denominator cannot be zero.');
    if(d<0n){n=-n;d=-d;}
    const g=gcd(n,d);
    this.n=n/g;this.d=d/g;
  }
  static of(n,d=1n){return new Rational(n,d);}
  static zero(){return new Rational(0n);}
  add(o){return new Rational(this.n*o.d+o.n*this.d,this.d*o.d);}
  sub(o){return new Rational(this.n*o.d-o.n*this.d,this.d*o.d);}
  mul(o){return new Rational(this.n*o.n,this.d*o.d);}
  div(o){if(o.n===0n)throw new RangeError('Cannot divide by zero.');return new Rational(this.n*o.d,this.d*o.n);}
  neg(){return new Rational(-this.n,this.d);}
  cmp(o){const a=this.n*o.d,b=o.n*this.d;return a<b?-1:a>b?1:0;}
  get isZero(){return this.n===0n;}
  get isPositive(){return this.n>0n;}
  get isNegative(){return this.n<0n;}
  valueOf(){return Number(this.n)/Number(this.d);}
  toJSON(){return {n:this.n.toString(),d:this.d.toString()};}
  static fromJSON(v){
    if(v instanceof Rational)return v;
    if(typeof v==='number')return Rational.fromString(String(v));
    if(typeof v==='string')return Rational.fromString(v);
    if(v&&typeof v==='object'&&('n'in v)&&('d'in v))return new Rational(v.n,v.d);
    throw new RangeError('Not a rational reading.');
  }
  static fromString(text){
    const s=String(text).trim();
    if(!s)throw new RangeError('Enter a reading such as 1/2, 2.5 or 4.');
    if(s.includes('/')){
      const [a,b]=s.split('/');
      if(s.split('/').length!==2)throw new RangeError('Use one fraction bar, e.g. 1/2.');
      return new Rational(a.trim(),b.trim());
    }
    if(s.includes('.')){
      const [whole,frac]=s.split('.');
      if(!/^-?\d+$/.test(whole)||!/^\d+$/.test(frac))throw new RangeError('Reading digits must be whole or decimal.');
      const sign=whole.startsWith('-')?-1n:1n;
      const mag=whole.replace('-','');
      return new Rational(sign*BigInt(mag+frac),10n**BigInt(frac.length));
    }
    if(!/^-?\d+$/.test(s))throw new RangeError('Reading must be an integer, decimal or fraction.');
    return new Rational(s,1n);
  }
  // Fraction when non-integral, otherwise plain integer; always exact.
  toString(){
    if(this.d===1n)return this.n.toString();
    return `${this.n}/${this.d}`;
  }
  // Decimal display with enough digits to stay faithful, plus exact fraction.
  format(digits=4){
    if(this.d===1n)return this.n.toString();
    const value=Number(this.n)/Number(this.d);
    const dec=value.toFixed(digits).replace(/0+$/,'').replace(/\.$/,'');
    return `${dec} (${this})`;
  }
}
export const r=(n,d)=>new Rational(n,d);
