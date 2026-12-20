import { App } from 'aws-cdk-lib'
import { DhoopDryStack } from '../lib/dhoopdry-stack'

const app = new App()
new DhoopDryStack(app, 'DhoopDryCore', { env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: process.env.DHOOPDRY_AWS_REGION || 'ap-south-1' } })
