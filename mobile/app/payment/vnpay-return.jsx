import * as WebBrowser from 'expo-web-browser';
import PaymentResultScreen from './result';

WebBrowser.maybeCompleteAuthSession();

export default function VnpayReturnScreen() {
  return <PaymentResultScreen forceVerifyFromServer />;
}
